import { Router } from 'express';
import { pool } from '../db.js';
const router = Router();

router.get('/categorias', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      'SELECT id_categoria, nombre_categoria FROM categoria ORDER BY nombre_categoria'
    );
    res.json(rows);
  } catch (err) { next(err); }
});

router.get('/proveedores/ranking', async (_req, res, next) => {
  try {
    const sql = `
      SELECT pr.nombre_proveedor,
             COUNT(DISTINCT ep.id_empresa) AS operadoras_activas
      FROM proveedor pr
      LEFT JOIN emp_proveedor ep ON ep.id_proveedor = pr.id_proveedor
      GROUP BY pr.nombre_proveedor
      ORDER BY operadoras_activas DESC, pr.nombre_proveedor;
    `;
    const { rows } = await pool.query(sql);
    res.json(rows);
  } catch (err) { next(err); }
});

export default router;
