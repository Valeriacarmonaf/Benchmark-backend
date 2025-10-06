// Backend/src/routes/productos.js
import express from 'express';
import { pool } from '../db.js';


const router = express.Router();

// GET /api/products?q=&categoryId=&limit=&offset=
router.get('/', async (req, res) => {
  try {
    const { q = '', categoryId = '', limit = 24, offset = 0 } = req.query;

    const hasQ = q.trim().length > 0;
    const hasCat = String(categoryId).trim().length > 0;

    const params = [];
    let idx = 1;
    const where = [];

    if (hasQ) {
      // buscar por nombre de producto o por nombre de operadora
      where.push(`(
        lower(p.nombre_producto) ILIKE lower('%' || $${idx} || '%')
        OR lower(e.nombre_empresa) ILIKE lower('%' || $${idx} || '%')
      )`);
      params.push(q.trim());
      idx++;
    }
    if (hasCat) {
      where.push(`c.id_categoria = $${idx}`);
      params.push(Number(categoryId));
      idx++;
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const sql = `
      WITH base AS (
        SELECT
          p.id_producto,
          p.nombre_producto,
          p.descripcion,
          ARRAY_AGG(DISTINCT e.nombre_empresa ORDER BY e.nombre_empresa) AS operadoras,
          ARRAY_AGG(DISTINCT c.nombre_categoria ORDER BY c.nombre_categoria) AS categorias
        FROM producto p
        LEFT JOIN emp_prod   ep ON ep.id_producto = p.id_producto
        LEFT JOIN empresa    e  ON e.id_empresa   = ep.id_empresa
        LEFT JOIN prod_cat   pc ON pc.id_producto = p.id_producto
        LEFT JOIN categoria  c  ON c.id_categoria = pc.id_categoria
        ${whereSql}
        GROUP BY p.id_producto
      )
      SELECT
        (SELECT COUNT(*) FROM base) AS total,
        json_agg(b.* ORDER BY b.nombre_producto) AS items
      FROM base b
      LIMIT 1
    `;

    const { rows } = await pool.query(sql, params);
    const row = rows[0] || { total: 0, items: [] };

    // paginación en memoria de ese json_agg:
    const start = Number(offset);
    const end = start + Number(limit);
    const items = (row.items || []).slice(start, end);

    res.json({ total: Number(row.total || 0), items });
  } catch (err) {
    console.error('GET /api/products error:', err);
    res.status(500).json({ error: 'Error consultando productos' });
  }
});

// endpoint de prueba para validar que hay datos
router.get('/debug', async (_req, res) => {
  const r = await pool.query(`SELECT id_producto, nombre_producto FROM producto LIMIT 5`);
  res.json({ count: r.rowCount, sample: r.rows });
});

export default router;
