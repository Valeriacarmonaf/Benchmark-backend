// Backend/src/routes/stats.js
import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();

/**
 * 1) Operadoras con presencia multinacional (por matriz)
 * Devuelve, por empresa matriz, en cuántos países tiene operadoras y el listado de países.
 */
router.get('/multinacional', async (_req, res, next) => {
    const sql = `
      SELECT
        m.id_empresa        AS id_matriz,
        m.nombre_empresa    AS matriz,
        COUNT(DISTINCT e.id_pais)::int AS paises_count,
        ARRAY_REMOVE(ARRAY_AGG(DISTINCT p.nombre_pais), NULL) AS paises
      FROM empresa m
      JOIN empresa e   ON e.fk_e = m.id_empresa           -- operadoras hijas
      LEFT JOIN pais p ON p.id_pais = e.id_pais
      WHERE e.fk_e IS NOT NULL
      GROUP BY m.id_empresa, m.nombre_empresa
      HAVING COUNT(DISTINCT e.id_pais) > 1
      ORDER BY paises_count DESC, matriz ASC;
    `;
    try {
      const { rows } = await pool.query(sql);
      res.json(rows);
    } catch (err) {
      console.error('Error /api/stats/multinacional:', err);
      res.status(500).json({ error: err.message });
    }
});

/**
 * 2) Top categorías por número de productos activos en la región
 * Cuenta productos distintos que estén ofrecidos al menos por una operadora.
 */
router.get('/top-categorias', async (_req, res, next) => {
    const sql = `
      SELECT
        c.id_categoria,
        c.nombre_categoria,
        COUNT(DISTINCT p.id_producto)::int AS productos_activos
      FROM categoria c
      JOIN prod_cat pc   ON pc.id_categoria = c.id_categoria     -- producto tiene categoría
      JOIN producto p    ON p.id_producto   = pc.id_producto
      JOIN emp_prod ep   ON ep.id_producto  = p.id_producto      -- producto está activo (lo ofrece alguna operadora)
      GROUP BY c.id_categoria, c.nombre_categoria
      HAVING COUNT(DISTINCT p.id_producto) > 0
      ORDER BY productos_activos DESC;
    `;
    try {
      const { rows } = await pool.query(sql);
      res.json(rows);
    } catch (err) {
      console.error('Error /api/stats/top-categorias:', err);
      res.status(500).json({ error: err.message });
    }
});

/**
 * 3) Ranking de países con menor "penetración VAS"
 * Def: productos distintos ofrecidos en el país / habitantes (por millón hab.)
 */
router.get('/penetracion-vas', async (_req, res, next) => {
    const sql = `
      WITH prod_por_pais AS (
        SELECT
          e.id_pais,
          COUNT(DISTINCT ep.id_producto) AS productos
        FROM emp_prod ep
        JOIN empresa e ON e.id_empresa = ep.id_empresa
        WHERE e.fk_e IS NOT NULL AND e.id_pais IS NOT NULL
        GROUP BY e.id_pais
      )
      SELECT
        p.id_pais,
        p.nombre_pais,
        p.total_habitantes,
        p.codigo_pais AS codigo,
        COALESCE(pp.productos, 0)::int AS productos,
        CASE
          WHEN p.total_habitantes > 0
          THEN ROUND( (COALESCE(pp.productos,0)::numeric / p.total_habitantes) * 1000000, 4)
          ELSE 0
        END AS productos_por_millon
      FROM pais p
      LEFT JOIN prod_por_pais pp ON pp.id_pais = p.id_pais
      WHERE p.total_habitantes IS NOT NULL
      ORDER BY productos_por_millon ASC, p.nombre_pais ASC;
    `;
    try {
      const { rows } = await pool.query(sql);
      res.json(rows);
    } catch (err) {
      console.error('Error /api/stats/penetracion-vas:', err);
      res.status(500).json({ error: err.message });
    }
});

/**
 * 4) Participación de países en el “mercado VAS” (dos vistas)
 * a) Por % de productos (distintos) presentes en cada país respecto al total regional.
 * b) Por % de operadoras respecto al total regional.
 */
router.get('/participacion-paises', async (_req, res, next) => {
    const sql = `
      WITH
      total_region_prod AS (
        SELECT COUNT(DISTINCT ep.id_producto) AS total_prod
        FROM emp_prod ep
      ),
      prod_por_pais AS (
        SELECT e.id_pais, COUNT(DISTINCT ep.id_producto) AS productos
        FROM emp_prod ep
        JOIN empresa e ON e.id_empresa = ep.id_empresa
        WHERE e.fk_e IS NOT NULL AND e.id_pais IS NOT NULL
        GROUP BY e.id_pais
      ),
      ops_por_pais AS (
        SELECT id_pais, COUNT(*) AS operadoras
        FROM empresa
        WHERE fk_e IS NOT NULL AND id_pais IS NOT NULL
        GROUP BY id_pais
      ),
      tot_ops AS (
        SELECT COUNT(*) AS total_ops
        FROM empresa
        WHERE fk_e IS NOT NULL AND id_pais IS NOT NULL
      )
      SELECT
  p.id_pais,
  p.nombre_pais,
  p.codigo_pais AS codigo,
  COALESCE(pp.productos,0)::int AS productos,
        COALESCE(op.operadoras,0)::int AS operadoras,
        CASE WHEN trp.total_prod > 0
             THEN ROUND( (COALESCE(pp.productos,0)::numeric / trp.total_prod) * 100, 2)
             ELSE 0 END AS pct_productos,
        CASE WHEN to2.total_ops > 0
             THEN ROUND( (COALESCE(op.operadoras,0)::numeric / to2.total_ops) * 100, 2)
             ELSE 0 END AS pct_operadoras
      FROM pais p
      LEFT JOIN prod_por_pais pp ON pp.id_pais = p.id_pais
      LEFT JOIN ops_por_pais  op ON op.id_pais = p.id_pais
      CROSS JOIN total_region_prod trp
      CROSS JOIN tot_ops to2
      WHERE p.id_pais IS NOT NULL
      ORDER BY pct_productos DESC, pct_operadoras DESC;
    `;
    try {
      const { rows } = await pool.query(sql);
      res.json(rows);
    } catch (err) {
      console.error('Error /api/stats/participacion-paises:', err);
      res.status(500).json({ error: err.message });
    }
});

/**
 * 5) Operadora con más productos asociados
 * Devuelve el top de operadoras por cantidad de productos distintos ofrecidos.
 */
router.get('/top-operadoras-productos', async (_req, res, next) => {
    const sql = `
      SELECT
        e.id_empresa,
        e.nombre_empresa AS operadora,
        COUNT(DISTINCT ep.id_producto)::int AS productos
      FROM emp_prod ep
      JOIN empresa e ON e.id_empresa = ep.id_empresa
      WHERE e.fk_e IS NOT NULL
      GROUP BY e.id_empresa, e.nombre_empresa
      ORDER BY productos DESC, operadora ASC;
    `;
    try {
      const { rows } = await pool.query(sql);
      res.json(rows);
    } catch (err) {
      console.error('Error /api/stats/top-operadoras-productos:', err);
      res.status(500).json({ error: err.message });
    }
});


export default router;
