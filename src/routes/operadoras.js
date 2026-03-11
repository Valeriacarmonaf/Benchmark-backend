// Backend/src/routes/operadoras.js
import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();

/**
 * GET /api/operadoras/matrices?q=
 * Lista empresas matriz (fk_e IS NULL). Búsqueda opcional por nombre.
 */
router.get('/matrices', async (req, res, next) => {
  try {
    const q = (req.query.q || '').toString().trim();

    const params = [];
    let where = 'e.fk_e IS NULL';
    if (q) {
      params.push(q);
      where += ` AND lower(e.nombre_empresa) ILIKE lower('%' || $${params.length} || '%')`;
    }

    const sql = `
      SELECT
        e.id_empresa,
        e.nombre_empresa
      FROM empresa e
      WHERE ${where}
      ORDER BY e.nombre_empresa;
    `;

    const { rows } = await pool.query(sql, params);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/operadoras?q=
 * Lista operadoras (empresas con fk_e IS NOT NULL). Búsqueda opcional por nombre.
 */
router.get('/', async (req, res, next) => {
  try {
    const q = (req.query.q || '').toString().trim();

    const params = [];
    let where = 'e.fk_e IS NOT NULL';
    if (q) {
      params.push(q);
      where += ` AND lower(e.nombre_empresa) ILIKE lower('%' || $${params.length} || '%')`;
    }

    const sql = `
      SELECT
        e.id_empresa,
        e.nombre_empresa,
        e.cantidad_usuarios,
        e.url,
        e.foto,
        e.id_pais,
        e.fk_e,
        m.nombre_empresa AS matriz,
        m.nombre_empresa AS empresa_matriz,
        p.nombre_pais
      FROM empresa e
      LEFT JOIN empresa  m ON m.id_empresa = e.fk_e
      LEFT JOIN pais     p ON p.id_pais    = e.id_pais
      WHERE ${where}
      ORDER BY e.nombre_empresa;
    `;
    const { rows } = await pool.query(sql, params);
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
      WHERE e.fk_e IS NOT NULL
        AND ($1 = '' OR e.nombre_empresa ILIKE '%' || $1 || '%')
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
 * GET /api/operadoras/:id
 * Detalle de una operadora (empresa hija: fk_e NO nulo).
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
        e.id_pais,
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
 * GET /api/operadoras/:id/vas?categoryId=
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

/**
 * POST /api/operadoras
 * Crear una nueva operadora (empresa hija). Body: { nombre_empresa, tipo_empresa, url, foto, cantidad_usuarios, fk_e, id_pais }
 */
router.post('/', async (req, res, next) => {
  try {
    console.log('POST /api/operadoras body:', req.body);
    const { nombre_empresa, tipo_empresa = null, url = null, foto = null, cantidad_usuarios = null, fk_e = null, id_pais = null } = req.body || {};
    if (!nombre_empresa) return res.status(400).json({ error: 'nombre_empresa requerido' });

    await pool.query('BEGIN');
      try {
        const ins = await pool.query(
          `INSERT INTO empresa (nombre_empresa, tipo_empresa, url, foto, cantidad_usuarios, fk_e, id_pais)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           RETURNING id_empresa, nombre_empresa, url, foto, id_pais, fk_e, cantidad_usuarios, tipo_empresa;`,
          [nombre_empresa, tipo_empresa, url, foto, cantidad_usuarios, fk_e, id_pais]
        );
        await pool.query('COMMIT');
        return res.status(201).json(ins.rows[0]);
      } catch (e) {
        // If duplicate name (unique constraint), return the existing row instead of failing.
        // Constraint name in Postgres for unique on nombre_empresa is likely 'empresa_nombre_empresa_key'.
        if (e && e.code === '23505') {
          await pool.query('ROLLBACK');
          try {
            const { rows } = await pool.query(`SELECT id_empresa, nombre_empresa, url, foto, id_pais, fk_e, cantidad_usuarios, tipo_empresa FROM empresa WHERE nombre_empresa = $1 LIMIT 1;`, [nombre_empresa]);
            if (rows[0]) return res.status(200).json(rows[0]);
          } catch (inner) {
            // fall through to next(err)
            return next(inner);
          }
        }
        // Other errors: rollback and forward
        await pool.query('ROLLBACK');
        return next(e);
      }
  } catch (err) {
    await pool.query('ROLLBACK');
    next(err);
  }
});

/**
 * PUT /api/operadoras/:id
 * Actualizar una operadora. Body igual al POST.
 */
router.put('/:id', async (req, res, next) => {
  try {
    console.log('PUT /api/operadoras/:id body:', req.params.id, req.body);
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'id inválido' });
    const { nombre_empresa, tipo_empresa = null, url = null, foto = null, cantidad_usuarios = null, fk_e = null, id_pais = null } = req.body || {};
    if (!nombre_empresa) return res.status(400).json({ error: 'nombre_empresa requerido' });

    await pool.query('BEGIN');
    const up = await pool.query(
      `UPDATE empresa SET nombre_empresa = $1, tipo_empresa = $2, url = $3, foto = $4, cantidad_usuarios = $5, fk_e = $6, id_pais = $7
       WHERE id_empresa = $8 AND fk_e IS NOT NULL
       RETURNING id_empresa, nombre_empresa, url, foto, id_pais, fk_e, cantidad_usuarios, tipo_empresa;`,
      [nombre_empresa, tipo_empresa, url, foto, cantidad_usuarios, fk_e, id_pais, id]
    );
    if (!up.rows[0]) { await pool.query('ROLLBACK'); return res.status(404).json({ error: 'Operadora no encontrada' }); }
    await pool.query('COMMIT');
    res.json(up.rows[0]);
  } catch (err) {
    await pool.query('ROLLBACK');
    next(err);
  }
});

/**
 * DELETE /api/operadoras/:id
 * Elimina una operadora y relaciones (emp_prod)
 */
router.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'id inválido' });

    await pool.query('BEGIN');
    // eliminar relaciones con productos
    await pool.query('DELETE FROM emp_prod WHERE id_empresa = $1', [id]);
    const { rows } = await pool.query('DELETE FROM empresa WHERE id_empresa = $1 RETURNING id_empresa', [id]);
    await pool.query('COMMIT');
    if (!rows[0]) return res.status(404).json({ error: 'Operadora no encontrada' });
    res.json({ ok: true });
  } catch (err) {
    await pool.query('ROLLBACK');
    next(err);
  }
});

export default router;
