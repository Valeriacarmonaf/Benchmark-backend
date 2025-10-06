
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
