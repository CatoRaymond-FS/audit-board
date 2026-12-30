import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import pg from 'pg';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 10_000,
});

const statusEnum = z.enum(['open', 'mitigated', 'accepted']);
const severityEnum = z.enum(['low', 'medium', 'high']);

const createNoteSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/, 'slug must be lowercase letters, numbers, and hyphens'),
  title: z.string().trim().min(3).max(160),
  severity: severityEnum.default('medium'),
});

const patchNoteSchema = z.object({
  status: statusEnum,
});

const idParamSchema = z.coerce.number().int().positive();

app.use(helmet());
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/notes', async (req, res, next) => {
  try {
    const status = req.query.status ? statusEnum.safeParse(req.query.status) : null;
    const severity = req.query.severity ? severityEnum.safeParse(req.query.severity) : null;

    if ((status && !status.success) || (severity && !severity.success)) {
      return res.status(400).json({ error: 'Invalid filter parameter' });
    }

    const conditions = [];
    const values = [];

    if (status?.success) {
      values.push(status.data);
      conditions.push(`status = $${values.length}`);
    }
    if (severity?.success) {
      values.push(severity.data);
      conditions.push(`severity = $${values.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT id, slug, title, status, severity, created_at
       FROM notes
       ${where}
       ORDER BY created_at DESC, id DESC`,
      values
    );
    return res.json(rows);
  } catch (err) {
    return next(err);
  }
});

app.post('/api/notes', async (req, res, next) => {
  try {
    const parsed = createNoteSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation failed',
        issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }

    const { slug, title, severity } = parsed.data;
    const { rows } = await pool.query(
      `INSERT INTO notes (slug, title, severity)
       VALUES ($1, $2, $3)
       RETURNING id, slug, title, status, severity, created_at`,
      [slug, title, severity]
    );
    return res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A note with that slug already exists' });
    }
    return next(err);
  }
});

app.patch('/api/notes/:id', async (req, res, next) => {
  try {
    const idParsed = idParamSchema.safeParse(req.params.id);
    const bodyParsed = patchNoteSchema.safeParse(req.body);
    if (!idParsed.success || !bodyParsed.success) {
      return res.status(400).json({ error: 'Invalid id or status' });
    }

    const { rows } = await pool.query(
      `UPDATE notes
       SET status = $1
       WHERE id = $2
       RETURNING id, slug, title, status, severity, created_at`,
      [bodyParsed.data.status, idParsed.data]
    );
    if (!rows.length) {
      return res.status(404).json({ error: 'Note not found' });
    }
    return res.json(rows[0]);
  } catch (err) {
    return next(err);
  }
});

app.delete('/api/notes/:id', async (req, res, next) => {
  try {
    const idParsed = idParamSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: 'Invalid id' });
    }

    const result = await pool.query('DELETE FROM notes WHERE id = $1', [idParsed.data]);
    if (!result.rowCount) {
      return res.status(404).json({ error: 'Note not found' });
    }
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Payload too large (10kb limit)' });
  }
  console.error(err);
  return res.status(500).json({ error: 'Internal server error' });
});

const port = Number(process.env.PORT) || 5055;
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  app.listen(port, '127.0.0.1', () => {
    console.log(`audit-board listening on http://127.0.0.1:${port}`);
  });
}

export { app, pool };
