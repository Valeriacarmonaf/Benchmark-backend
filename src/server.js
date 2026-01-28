import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { ping } from './db.js';
import operadorasRouter from './routes/operadoras.js';
import catalogoRouter from './routes/catalogo.js';
import homeRouter from './routes/home.js';   
import proveedoresRouter from './routes/proveedores.js';
import productosRouter from './routes/productos.js'; 
import statsRouter from './routes/stats.js';

const app = express();
app.use(cors({ origin: ['http://localhost:5173'], credentials: true }));
app.use(express.json());

app.get('/api/health', async (_req, res) => {
  try { await ping(); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.use('/api/operadoras', operadorasRouter);
app.use('/api/catalogo', catalogoRouter);
app.use('/api', homeRouter); 
app.use('/api/proveedores', proveedoresRouter);
app.use('/api/products', productosRouter);
app.use('/api/stats', statsRouter);

app.use((err, _req, res, _next) => {
  console.error(err.stack || err);
  // In development return the real error message to help debugging.
  if (process.env.NODE_ENV === 'production') {
    res.status(500).json({ error: 'Internal error' });
  } else {
    res.status(500).json({ error: err.message || String(err) });
  }
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`API en http://localhost:${PORT}`));

export default app; 
