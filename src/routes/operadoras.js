// Backend/src/routes/operadoras.js
import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();

/**
 * GET /api/operadoras?q=
 * Devuelve TODAS las operadoras registradas fk_e IS NOT NULL.
 */
router.get('/', async (req, res, next) => {
  try {
    const q = (req.query.q || '').toString().trim();

    const sql = `
      SELECT
        e.id_empresa,
        e.nombre_empresa,
        e.tipo_empresa,
        e.foto,               -- logo (si lo usas en las tarjetas)
        e.url,                -- opcional
        e.id_pais,
        e.fk_e,
        p.nombre_pais,
        m.nombre_empresa AS matriz
      FROM empresa e
      LEFT JOIN pais    p ON p.id_pais    = e.id_pais
      LEFT JOIN empresa m ON m.id_empresa = e.fk_e
      WHERE e.fk_e IS NOT NULL
        AND ($1 = '' OR lower(e.nombre_empresa) ILIKE lower('%' || $1 || '%'))
      ORDER BY e.nombre_empresa
      LIMIT 100;
    `;

    const { rows } = await pool.query(sql, [q]);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/operadoras/portafolio?operadora=&categoria=&limit=&offset=
 * Productos (y categorías) asociados a una operadora.
 */
router.get('/portafolio', async (req, res, next) => {
  try {
    const operadora = (req.query.operadora || '').toString();
    const categoria = (req.query.categoria || '').toString();
    const limit = Number(req.query.limit || 50);
    const offset = Number(req.query.offset || 0);

    const sql = `
      SELECT
        e.nombre_empresa AS operadora,
        p.nombre_producto,
        c.nombre_categoria
      FROM empresa e
      JOIN emp_prod   ep  ON ep.id_empresa  = e.id_empresa
      JOIN producto   p   ON p.id_producto  = ep.id_producto
      LEFT JOIN prod_cat pc ON pc.id_producto = p.id_producto
      LEFT JOIN categoria c ON c.id_categoria = pc.id_categoria
      WHERE ($1 = '' OR e.nombre_empresa ILIKE '%' || $1 || '%')
        AND ($2 = '' OR c.nombre_categoria ILIKE '%' || $2 || '%')
      ORDER BY c.nombre_categoria NULLS LAST, p.nombre_producto
      LIMIT $3 OFFSET $4;
    `;

    const { rows } = await pool.query(sql, [operadora, categoria, limit, offset]);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

export default router;
