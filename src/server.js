import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { ping } from './db.js';
import operadorasRouter from './routes/operadoras.js';
import catalogoRouter from './routes/catalogo.js';
import homeRouter from './routes/home.js';   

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

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal error' });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`API en http://localhost:${PORT}`));
