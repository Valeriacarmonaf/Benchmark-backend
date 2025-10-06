// Backend/src/routes/operadoras.js
import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();

/**
 * GET /api/operadoras?q=
 * Devuelve TODAS las operadoras registradas (empresas con fk_e IS NOT NULL).
 * Filtro opcional por nombre: ?q=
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

/**
 * NEW: GET /api/operadoras/:id
 * Detalle de una operadora (empresa hija: fk_e NO nulo) por ID.
 */
router.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'id inválido' });

    const sql = `
      SELECT
        e.id_empresa,
        e.nombre_empresa,
        e.url,
        e.foto,
        e.fk_e,
        m.nombre_empresa AS empresa_matriz
      FROM empresa e
      LEFT JOIN empresa m ON m.id_empresa = e.fk_e
      WHERE e.id_empresa = $1
        AND e.fk_e IS NOT NULL
      LIMIT 1;
    `;
    const { rows } = await pool.query(sql, [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Operadora no encontrada' });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

/**
 * NEW: GET /api/operadoras/:id/vas?categoryId=
 * Productos (VAS) asociados a una operadora por ID, filtrables por categoría.
 */
router.get('/:id/vas', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'id inválido' });

    const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;

    const params = [id];
    let whereCat = '';
    if (Number.isFinite(categoryId)) {
      params.push(categoryId);
      whereCat = `AND c.id_categoria = $2`;
    }

    const sql = `
      SELECT
        p.id_producto,
        p.nombre_producto,
        p.descripcion,
        COALESCE(
          ARRAY_AGG(DISTINCT c.nombre_categoria)
          FILTER (WHERE c.id_categoria IS NOT NULL),
          '{}'
        ) AS categorias
      FROM emp_prod   ep
      JOIN producto   p  ON p.id_producto  = ep.id_producto
      LEFT JOIN prod_cat pc ON pc.id_producto = p.id_producto
      LEFT JOIN categoria c ON c.id_categoria = pc.id_categoria
      WHERE ep.id_empresa = $1
        ${whereCat}
      GROUP BY p.id_producto
      ORDER BY p.nombre_producto;
    `;
    const { rows } = await pool.query(sql, params);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

export default router;
