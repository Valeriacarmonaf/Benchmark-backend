
import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();

/**
 * GET /api/proveedores?q=texto
 * Devuelve proveedores con lista de clientes (empresas) agregada.
 * Filtra por nombre de proveedor o por nombre de empresa cliente.
 */
router.get('/', async (req, res, next) => {
  try {
    const q = (req.query.q || '').trim();
    const hasQ = q.length > 0;

    const params = [];
    let where = '';

    if (hasQ) {
      params.push(`%${q}%`, `%${q}%`);
      where = `
        WHERE p.nombre_proveedor ILIKE $1
           OR EXISTS (
                SELECT 1
                FROM emp_prov ep                 -- <- aquí
                JOIN empresa e ON e.id_empresa = ep.id_empresa
                WHERE ep.id_proveedor = p.id_proveedor
                  AND e.nombre_empresa ILIKE $2
           )
      `;
    }

    const { rows } = await pool.query(
      `
      SELECT
        p.id_proveedor,
        p.nombre_proveedor,
        COALESCE(p.descripcion_proveedor, '') AS descripcion_proveedor,
        COALESCE(
          (
            SELECT string_agg(DISTINCT e.nombre_empresa, ', ' ORDER BY e.nombre_empresa)
            FROM emp_prov ep                   -- <- y aquí
            JOIN empresa e ON e.id_empresa = ep.id_empresa
            WHERE ep.id_proveedor = p.id_proveedor
          ), ''
        ) AS clientes
      FROM proveedor p
      ${where}
      ORDER BY p.nombre_proveedor;
      `,
      params
    );

    res.json(rows);
  } catch (err) { next(err); }
});

export default router;

/**
 * POST /api/proveedores
 * Crear proveedor y asociar clientes (empresas)
 * body: { nombre_proveedor, descripcion_proveedor, clientes: [id_empresa,...] }
 */
router.post('/', async (req, res, next) => {
  try {
    const { nombre_proveedor, descripcion_proveedor, clientes = [] } = req.body;
    if (!nombre_proveedor) return res.status(400).json({ error: 'nombre_proveedor requerido' });

    await pool.query('BEGIN');
    const r = await pool.query(
      `INSERT INTO proveedor (nombre_proveedor, descripcion_proveedor) VALUES ($1,$2) RETURNING id_proveedor, nombre_proveedor, descripcion_proveedor;`,
      [nombre_proveedor, descripcion_proveedor || null]
    );
    const id = r.rows[0].id_proveedor;
    // insertar relaciones emp_prov
    if (Array.isArray(clientes) && clientes.length > 0) {
      const q = `INSERT INTO emp_prov (id_empresa, id_proveedor) VALUES ${clientes.map((_,i)=>`($${i*2+1}, $${i*2+2})`).join(',')}`;
      const params = clientes.flatMap(idEmpresa => [idEmpresa, id]);
      await pool.query(q, params);
    }
    await pool.query('COMMIT');
    res.status(201).json(r.rows[0]);
  } catch (err) { await pool.query('ROLLBACK'); next(err); }
});

/**
 * PUT /api/proveedores/:id
 * Actualizar proveedor y sus clientes (reemplaza la lista)
 */
router.put('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'id inválido' });
    const { nombre_proveedor, descripcion_proveedor, clientes = [] } = req.body;
    if (!nombre_proveedor) return res.status(400).json({ error: 'nombre_proveedor requerido' });

    await pool.query('BEGIN');
    const r = await pool.query(
      `UPDATE proveedor SET nombre_proveedor = $1, descripcion_proveedor = $2 WHERE id_proveedor = $3 RETURNING id_proveedor, nombre_proveedor, descripcion_proveedor;`,
      [nombre_proveedor, descripcion_proveedor || null, id]
    );
    if (!r.rows[0]) { await pool.query('ROLLBACK'); return res.status(404).json({ error: 'Proveedor no encontrado' }); }
    // reemplazar relaciones
    await pool.query('DELETE FROM emp_prov WHERE id_proveedor = $1', [id]);
    if (Array.isArray(clientes) && clientes.length > 0) {
      const q = `INSERT INTO emp_prov (id_empresa, id_proveedor) VALUES ${clientes.map((_,i)=>`($${i*2+1}, $${i*2+2})`).join(',')}`;
      const params = clientes.flatMap(idEmpresa => [idEmpresa, id]);
      await pool.query(q, params);
    }
    await pool.query('COMMIT');
    res.json(r.rows[0]);
  } catch (err) { await pool.query('ROLLBACK'); next(err); }
});

/**
 * DELETE /api/proveedores/:id
 */
router.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'id inválido' });
    await pool.query('BEGIN');
    await pool.query('DELETE FROM emp_prov WHERE id_proveedor = $1', [id]);
    const { rows } = await pool.query('DELETE FROM proveedor WHERE id_proveedor = $1 RETURNING id_proveedor', [id]);
    await pool.query('COMMIT');
    if (!rows[0]) return res.status(404).json({ error: 'Proveedor no encontrado' });
    res.json({ ok: true });
  } catch (err) { await pool.query('ROLLBACK'); next(err); }
});
