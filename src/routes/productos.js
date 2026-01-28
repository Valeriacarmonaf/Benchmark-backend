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

/**
 * POST /api/products
 * Crear producto y asociar categoría(ies) y operadora(s)
 * body: { nombre_producto, descripcion, categorias: [id_categoria,...], operadoras: [id_empresa,...] }
 */
router.post('/', async (req, res) => {
  try {
    const { nombre_producto, descripcion, categorias = [], operadoras = [] } = req.body;
    if (!nombre_producto) return res.status(400).json({ error: 'nombre_producto requerido' });

    await pool.query('BEGIN');
    const ins = await pool.query(
      `INSERT INTO producto (nombre_producto, descripcion) VALUES ($1,$2) RETURNING id_producto, nombre_producto, descripcion;`,
      [nombre_producto, descripcion || null]
    );
    const id = ins.rows[0].id_producto;

    if (Array.isArray(categorias) && categorias.length > 0) {
      const q = `INSERT INTO prod_cat (id_producto, id_categoria) VALUES ${categorias.map((_,i)=>`($${i*2+1}, $${i*2+2})`).join(',')}`;
      const params = categorias.flatMap(catId => [id, catId]);
      await pool.query(q, params);
    }

    if (Array.isArray(operadoras) && operadoras.length > 0) {
      const q2 = `INSERT INTO emp_prod (id_empresa, id_producto) VALUES ${operadoras.map((_,i)=>`($${i*2+1}, $${i*2+2})`).join(',')}`;
      const params2 = operadoras.flatMap(eid => [eid, id]);
      await pool.query(q2, params2);
    }

    await pool.query('COMMIT');
    res.status(201).json(ins.rows[0]);
  } catch (err) {
    await pool.query('ROLLBACK');
    console.error('POST /api/products error:', err);
    res.status(500).json({ error: 'Error creando producto' });
  }
});

/**
 * PUT /api/products/:id
 * Actualizar producto y sus relaciones (reemplaza listas)
 */
router.put('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'id inválido' });
    const { nombre_producto, descripcion, categorias = [], operadoras = [] } = req.body;
    if (!nombre_producto) return res.status(400).json({ error: 'nombre_producto requerido' });

    await pool.query('BEGIN');
    const up = await pool.query(
      `UPDATE producto SET nombre_producto = $1, descripcion = $2 WHERE id_producto = $3 RETURNING id_producto, nombre_producto, descripcion;`,
      [nombre_producto, descripcion || null, id]
    );
    if (!up.rows[0]) { await pool.query('ROLLBACK'); return res.status(404).json({ error: 'Producto no encontrado' }); }

    await pool.query('DELETE FROM prod_cat WHERE id_producto = $1', [id]);
    if (Array.isArray(categorias) && categorias.length > 0) {
      const q = `INSERT INTO prod_cat (id_producto, id_categoria) VALUES ${categorias.map((_,i)=>`($${i*2+1}, $${i*2+2})`).join(',')}`;
      const params = categorias.flatMap(catId => [id, catId]);
      await pool.query(q, params);
    }

    await pool.query('DELETE FROM emp_prod WHERE id_producto = $1', [id]);
    if (Array.isArray(operadoras) && operadoras.length > 0) {
      const q2 = `INSERT INTO emp_prod (id_empresa, id_producto) VALUES ${operadoras.map((_,i)=>`($${i*2+1}, $${i*2+2})`).join(',')}`;
      const params2 = operadoras.flatMap(eid => [eid, id]);
      await pool.query(q2, params2);
    }

    await pool.query('COMMIT');
    res.json(up.rows[0]);
  } catch (err) {
    await pool.query('ROLLBACK');
    console.error('PUT /api/products/:id error:', err);
    res.status(500).json({ error: 'Error actualizando producto' });
  }
});

/**
 * DELETE /api/products/:id
 */
router.delete('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'id inválido' });
    await pool.query('BEGIN');
    await pool.query('DELETE FROM prod_cat WHERE id_producto = $1', [id]);
    await pool.query('DELETE FROM emp_prod WHERE id_producto = $1', [id]);
    const { rows } = await pool.query('DELETE FROM producto WHERE id_producto = $1 RETURNING id_producto', [id]);
    await pool.query('COMMIT');
    if (!rows[0]) return res.status(404).json({ error: 'Producto no encontrado' });
    res.json({ ok: true });
  } catch (err) { await pool.query('ROLLBACK'); console.error(err); res.status(500).json({ error: 'Error eliminando producto' }); }
});
