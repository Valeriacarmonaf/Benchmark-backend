import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();

/**
 * GET /api/paises
 * Lista de países para el dropdown
 */
router.get('/paises', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id_pais, nombre_pais
       FROM pais
       WHERE nombre_pais IS NOT NULL
       ORDER BY nombre_pais;`
    );
    res.json(rows);
  } catch (err) { next(err); }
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
