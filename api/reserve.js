import { neon } from '@neondatabase/serverless';

const BRANCHES = ['본점', '동부점', '서부지점'];
const PRODUCTS = ['한우 세트', '과일 세트', '쌀 세트'];

let tableReady = false;

async function ensureTable(sql) {
  if (tableReady) return;
  await sql`
    CREATE TABLE IF NOT EXISTS reservations (
      id          SERIAL PRIMARY KEY,
      name        TEXT        NOT NULL,
      branch      TEXT        NOT NULL,
      product     TEXT        NOT NULL,
      quantity    INTEGER     NOT NULL CHECK (quantity > 0),
      pickup_date DATE        NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  tableReady = true;
}

function isValidDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(text + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === text;
}

function readBody(req) {
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  return body && typeof body === 'object' ? body : {};
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (!process.env.DATABASE_URL) {
    return res.status(500).json({ error: 'DATABASE_URL 환경 변수가 설정되지 않았습니다.' });
  }

  const sql = neon(process.env.DATABASE_URL);

  try {
    await ensureTable(sql);

    if (req.method === 'POST') {
      const body = readBody(req);
      const name = String(body.name ?? '').trim();
      const branch = String(body.branch ?? '').trim();
      const product = String(body.product ?? '').trim();
      const quantity = Number(body.quantity);
      const pickupDate = String(body.pickupDate ?? '').trim();

      if (!name || name.length > 30) {
        return res.status(400).json({ error: '이름을 1자 이상 30자 이하로 입력해 주세요.' });
      }
      if (!BRANCHES.includes(branch)) {
        return res.status(400).json({ error: '받을 지점을 다시 골라 주세요.' });
      }
      if (!PRODUCTS.includes(product)) {
        return res.status(400).json({ error: '상품을 다시 골라 주세요.' });
      }
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
        return res.status(400).json({ error: '수량은 1에서 99 사이로 입력해 주세요.' });
      }
      if (!isValidDate(pickupDate)) {
        return res.status(400).json({ error: '받을 날짜를 다시 골라 주세요.' });
      }

      const rows = await sql`
        INSERT INTO reservations (name, branch, product, quantity, pickup_date)
        VALUES (${name}, ${branch}, ${product}, ${quantity}, ${pickupDate})
        RETURNING id, created_at
      `;

      return res.status(201).json({
        ok: true,
        id: rows[0].id,
        createdAt: rows[0].created_at
      });
    }

    if (req.method === 'GET') {
      const rows = await sql`
        SELECT
          id,
          name,
          branch,
          product,
          quantity,
          to_char(pickup_date, 'YYYY-MM-DD') AS pickup_date,
          created_at
        FROM reservations
        ORDER BY id DESC
        LIMIT 50
      `;
      return res.status(200).json({ reservations: rows });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: '허용되지 않는 요청 방식입니다.' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: '서버 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' });
  }
}
