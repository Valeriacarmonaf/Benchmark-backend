import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();

/**
 * GET /api/paises
 * Lista de países para el dropdown
 */
router.get('/paises', async (_req, res, next) => {
  try {
    // Intentamos la consulta con los campos nuevos. Si la tabla no tiene esas columnas
    // (p. ej. en entornos no migrados) hacemos un fallback a la consulta antigua.
   const enhancedSql = `SELECT id_pais, nombre_pais, total_habitantes, codigo_pais AS codigo
     FROM pais
       WHERE nombre_pais IS NOT NULL
       ORDER BY nombre_pais;`;

    try {
      const { rows } = await pool.query(enhancedSql);
      return res.json(rows);
    } catch (e) {
      // Si falla por columna inexistente u otro problema, caeremos al fallback.
      console.warn('GET /api/paises: enhanced query failed, falling back:', e.message || e);
      const { rows } = await pool.query(
        `SELECT id_pais, nombre_pais
         FROM pais
         WHERE nombre_pais IS NOT NULL
         ORDER BY nombre_pais;`
      );
      // Mapear filas para incluir las claves esperadas por el frontend
      const mapped = rows.map(r => ({ id_pais: r.id_pais, nombre_pais: r.nombre_pais, total_habitantes: null, codigo: null }));
      return res.json(mapped);
    }
  } catch (err) { next(err); }
});

/**
 * POST /api/paises
 * Crear país. Body: { nombre_pais }
 */
router.post('/paises', async (req, res, next) => {
  try {
    const { nombre_pais, total_habitantes = null, codigo = null } = req.body || {};
    if (!nombre_pais || String(nombre_pais).trim() === '') return res.status(400).json({ error: 'nombre_pais requerido' });
    const ins = await pool.query(
      `INSERT INTO pais (nombre_pais, total_habitantes, codigo_pais) VALUES ($1,$2,$3) RETURNING id_pais, nombre_pais, total_habitantes, codigo_pais AS codigo;`,
      [String(nombre_pais).trim(), total_habitantes === null ? null : Number(total_habitantes), codigo === null ? null : String(codigo).trim()]
    );
    res.status(201).json(ins.rows[0]);
  } catch (err) { next(err); }
});

/**
 * PUT /api/paises/:id
 * Actualizar nombre de país
 */
router.put('/paises/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'id inválido' });
    const { nombre_pais, total_habitantes = null, codigo = null } = req.body || {};
    if (!nombre_pais || String(nombre_pais).trim() === '') return res.status(400).json({ error: 'nombre_pais requerido' });
    const up = await pool.query(
      `UPDATE pais SET nombre_pais = $1, total_habitantes = $2, codigo_pais = $3 WHERE id_pais = $4 RETURNING id_pais, nombre_pais, total_habitantes, codigo_pais AS codigo;`,
      [String(nombre_pais).trim(), total_habitantes === null ? null : Number(total_habitantes), codigo === null ? null : String(codigo).trim(), id]
    );
    if (!up.rows[0]) return res.status(404).json({ error: 'País no encontrado' });
    res.json(up.rows[0]);
  } catch (err) { next(err); }
});

/**
 * DELETE /api/paises/:id
 * Eliminar país (si es necesario)
 */
router.delete('/paises/:id', async (_req, res) => {
  // Deletion of countries is not allowed through the API.
  res.status(405).json({ error: 'Eliminación de países no permitida' });
});

/**
 * GET /api/home?paisId=XX
 * Devuelve:
 *  - pais: { id_pais, nombre_pais, total_habitantes }
 *  - marketshare: [{ id_empresa, nombre_empresa, cantidad_usuarios, porcentaje }]
 *  - kpis: { operadoras, productos }
 *  - operadoras: [{ id_empresa, nombre_empresa }]
 */
router.get('/home', async (req, res, next) => {
  try {
    const paisId = Number(req.query.paisId);
    if (!Number.isFinite(paisId)) {
      return res.status(400).json({ error: 'paisId requerido (numérico)' });
    }

    // 1) Datos del país
    const paisQ = pool.query(
      `SELECT id_pais, nombre_pais, total_habitantes
       FROM pais
       WHERE id_pais = $1;`,
      [paisId]
    );

    // Definición de "operadora" 
    // empresas con id_pais = paisId y que sean filiales (fk_e no nulo)
    // o que tengan productos asociados.
    const baseOperadorasSQL = `
      SELECT e.id_empresa, e.nombre_empresa, COALESCE(e.cantidad_usuarios,0)::BIGINT AS usuarios
      FROM empresa e
      WHERE e.id_pais = $1
        AND (e.fk_e IS NOT NULL
             OR EXISTS (SELECT 1 FROM emp_prod ep WHERE ep.id_empresa = e.id_empresa))
    `;

    // 2) Marketshare: usuarios y porcentaje por operadora
    const marketQ = pool.query(
      `
      WITH base AS (${baseOperadorasSQL}),
      total AS (SELECT SUM(usuarios)::NUMERIC AS suma FROM base)
      SELECT b.id_empresa,
             b.nombre_empresa,
             b.usuarios AS cantidad_usuarios,
             CASE
               WHEN t.suma > 0 THEN ROUND((b.usuarios * 100.0 / t.suma)::numeric, 2)
               ELSE 0
             END AS porcentaje
      FROM base b CROSS JOIN total t
      ORDER BY porcentaje DESC, nombre_empresa;
      `,
      [paisId]
    );

    // 3) KPIs: #operadoras y #productos VAS en ese país
    const kpisQ = pool.query(
      `
      WITH base AS (${baseOperadorasSQL})
      SELECT
        (SELECT COUNT(*) FROM base) AS operadoras,
        (
          SELECT COUNT(DISTINCT p.id_producto)
          FROM base b
          JOIN emp_prod ep ON ep.id_empresa = b.id_empresa
          JOIN producto p  ON p.id_producto = ep.id_producto
        ) AS productos;
      `,
      [paisId]
    );

    // 4) Galería de operadoras (nombres)
    const opsQ = pool.query(
      `
      ${baseOperadorasSQL}
      ORDER BY nombre_empresa;
      `,
      [paisId]
    );

    const [paisR, marketR, kpisR, opsR] = await Promise.all([paisQ, marketQ, kpisQ, opsQ]);

    if (paisR.rowCount === 0) {
      return res.status(404).json({ error: 'País no encontrado' });
    }

    res.json({
      pais: paisR.rows[0],
      marketshare: marketR.rows,
      kpis: kpisR.rows[0],
      operadoras: opsR.rows.map(r => ({ id_empresa: r.id_empresa, nombre_empresa: r.nombre_empresa })),
    });
  } catch (err) { next(err); }
});

export default router;
