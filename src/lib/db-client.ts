import Database from '@tauri-apps/plugin-sql';

function safeRandomUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const isTauri = typeof window !== 'undefined' && !!(window as any).__TAURI_INTERNALS__;

let dbPromise: Promise<Database> | null = null;

export async function getDb(): Promise<Database> {
  if (typeof window === 'undefined') {
    throw new Error('Database client should only be accessed in browser context');
  }
  
  if (!dbPromise) {
    dbPromise = Database.load('sqlite:upshop.db').then(async (db) => {
      // Enable foreign keys if possible (some SQLite versions do this automatically)
      try {
        await db.execute('PRAGMA foreign_keys = ON');
      } catch (e) {
        console.warn('Could not set foreign_keys pragma', e);
      }

      // Initialize tables
      await db.execute(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT UNIQUE NOT NULL,
          passwordHash TEXT NOT NULL,
          fullName TEXT,
          businessName TEXT,
          location TEXT,
          photoUrl TEXT,
          currentWeek TEXT DEFAULT 'Week 1',
          revenueTarget REAL DEFAULT 0,
          motto TEXT,
          operationPeriodMode TEXT DEFAULT 'weeks',
          receiptPrintingEnabled INTEGER DEFAULT 1,
          printerName TEXT DEFAULT 'UPshop Thermal Receipt-58',
          printerStatus TEXT DEFAULT 'Online',
          printerIp TEXT DEFAULT '192.168.8.100'
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS products (
          id TEXT PRIMARY KEY,
          userId TEXT NOT NULL,
          name TEXT NOT NULL,
          category TEXT NOT NULL,
          price REAL NOT NULL,
          warehouseStock INTEGER DEFAULT 0,
          shopStock INTEGER DEFAULT 0,
          minStockLevel INTEGER DEFAULT 5,
          imageUrl TEXT,
          imagePath TEXT,
          FOREIGN KEY(userId) REFERENCES users(id)
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS movements (
          id TEXT PRIMARY KEY,
          userId TEXT NOT NULL,
          productName TEXT NOT NULL,
          quantity INTEGER NOT NULL,
          type TEXT NOT NULL,
          destination TEXT NOT NULL,
          week TEXT NOT NULL,
          timestamp TEXT NOT NULL,
          FOREIGN KEY(userId) REFERENCES users(id)
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS sales (
          id TEXT PRIMARY KEY,
          userId TEXT NOT NULL,
          week TEXT NOT NULL,
          total REAL NOT NULL,
          paymentMethod TEXT DEFAULT 'cash',
          customerName TEXT DEFAULT 'Normal Customer',
          status TEXT DEFAULT 'paid',
          dueDate TEXT,
          amountPaid REAL DEFAULT 0,
          dismissed INTEGER DEFAULT 0,
          timestamp TEXT NOT NULL,
          FOREIGN KEY(userId) REFERENCES users(id)
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS sale_items (
          id TEXT PRIMARY KEY,
          saleId TEXT NOT NULL,
          productId TEXT NOT NULL,
          name TEXT NOT NULL,
          price REAL NOT NULL,
          quantity INTEGER NOT NULL,
          FOREIGN KEY(saleId) REFERENCES sales(id) ON DELETE CASCADE
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS returns (
          id TEXT PRIMARY KEY,
          userId TEXT NOT NULL,
          saleId TEXT NOT NULL,
          productName TEXT NOT NULL,
          quantity INTEGER NOT NULL,
          amount REAL NOT NULL,
          reason TEXT,
          status TEXT DEFAULT 'reinstated',
          dismissed INTEGER DEFAULT 0,
          timestamp TEXT NOT NULL,
          FOREIGN KEY(userId) REFERENCES users(id)
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS agents (
          id TEXT PRIMARY KEY,
          adminId TEXT NOT NULL,
          username TEXT NOT NULL,
          passwordHash TEXT NOT NULL,
          fullName TEXT NOT NULL,
          status TEXT DEFAULT 'Active',
          createdAt TEXT NOT NULL,
          FOREIGN KEY(adminId) REFERENCES users(id) ON DELETE CASCADE
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS creditors (
          id TEXT PRIMARY KEY,
          userId TEXT NOT NULL,
          supplierName TEXT NOT NULL,
          supplierContact TEXT,
          productName TEXT NOT NULL,
          quantity INTEGER NOT NULL,
          unitType TEXT,
          buyingPrice REAL NOT NULL,
          totalAmount REAL NOT NULL,
          amountPaid REAL DEFAULT 0,
          paymentMode TEXT DEFAULT 'credit',
          paymentDays INTEGER DEFAULT 0,
          dueDate TEXT,
          status TEXT DEFAULT 'unpaid',
          dismissed INTEGER DEFAULT 0,
          timestamp TEXT NOT NULL,
          FOREIGN KEY(userId) REFERENCES users(id)
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS partners (
          id TEXT PRIMARY KEY,
          userId TEXT NOT NULL,
          name TEXT NOT NULL,
          category TEXT,
          contactPerson TEXT,
          phone TEXT,
          email TEXT,
          location TEXT,
          FOREIGN KEY(userId) REFERENCES users(id)
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS orders (
          id TEXT PRIMARY KEY,
          userId TEXT NOT NULL,
          week TEXT NOT NULL,
          total REAL NOT NULL,
          paymentMethod TEXT DEFAULT 'cash',
          cashSubtype TEXT DEFAULT 'hard_cash',
          cashAmount REAL DEFAULT 0,
          creditAmount REAL DEFAULT 0,
          customerName TEXT DEFAULT 'Normal Customer',
          status TEXT DEFAULT 'pending',
          dueDate TEXT,
          timestamp TEXT NOT NULL,
          items TEXT NOT NULL,
          FOREIGN KEY(userId) REFERENCES users(id)
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS product_types (
          id TEXT PRIMARY KEY,
          userId TEXT NOT NULL,
          productName TEXT NOT NULL,
          typeName TEXT NOT NULL,
          buyingPrice REAL DEFAULT 0,
          price REAL DEFAULT 0,
          warehouseStock INTEGER DEFAULT 0,
          shopStock INTEGER DEFAULT 0,
          piecesPerBox INTEGER DEFAULT 1,
          imageUrl TEXT,
          createdAt TEXT,
          updatedAt TEXT,
          FOREIGN KEY(userId) REFERENCES users(id)
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS notes (
          id TEXT PRIMARY KEY,
          userId TEXT NOT NULL,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          tags TEXT,
          category TEXT DEFAULT 'general',
          isPinned INTEGER DEFAULT 0,
          status TEXT DEFAULT 'active',
          dueDate TEXT,
          timestamp TEXT NOT NULL,
          FOREIGN KEY(userId) REFERENCES users(id)
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS sync_outbox (
          id TEXT PRIMARY KEY,
          entityType TEXT NOT NULL,
          entityId TEXT NOT NULL,
          businessId TEXT NOT NULL,
          operation TEXT NOT NULL CHECK (operation IN ('upsert', 'delete')),
          createdAt TEXT NOT NULL,
          lastError TEXT,
          UNIQUE(entityType, entityId)
        )
      `);

      await db.execute(`
        CREATE TABLE IF NOT EXISTS business_sync_records (
          entityType TEXT NOT NULL,
          entityId TEXT NOT NULL,
          businessId TEXT NOT NULL,
          payload TEXT NOT NULL,
          updatedAt TEXT NOT NULL,
          isDeleted INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (businessId, entityType, entityId)
        )
      `);

      // Dynamic check for any missing columns
      try {
        const userColumns = await db.select<any[]>("PRAGMA table_info(users)");
        const userColumnNames = userColumns.map(c => c.name);
        
        if (!userColumnNames.includes('motto')) {
          await db.execute('ALTER TABLE users ADD COLUMN motto TEXT');
        }
        if (!userColumnNames.includes('operationPeriodMode')) {
          await db.execute('ALTER TABLE users ADD COLUMN operationPeriodMode TEXT DEFAULT \'weeks\'');
        }
        if (!userColumnNames.includes('receiptPrintingEnabled')) {
          await db.execute('ALTER TABLE users ADD COLUMN receiptPrintingEnabled INTEGER DEFAULT 1');
        }
        if (!userColumnNames.includes('printerName')) {
          await db.execute('ALTER TABLE users ADD COLUMN printerName TEXT DEFAULT \'UPshop Thermal Receipt-58\'');
        }
        if (!userColumnNames.includes('printerStatus')) {
          await db.execute('ALTER TABLE users ADD COLUMN printerStatus TEXT DEFAULT \'Online\'');
        }
        if (!userColumnNames.includes('printerIp')) {
          await db.execute('ALTER TABLE users ADD COLUMN printerIp TEXT DEFAULT \'192.168.8.100\'');
        }
        if (!userColumnNames.includes('receiptPaperWidth')) {
          await db.execute('ALTER TABLE users ADD COLUMN receiptPaperWidth TEXT DEFAULT \'58mm\'');
        }

        const returnColumns = await db.select<any[]>("PRAGMA table_info(returns)");
        const returnColumnNames = returnColumns.map(c => c.name);
        if (!returnColumnNames.includes('dismissed')) {
          await db.execute('ALTER TABLE returns ADD COLUMN dismissed INTEGER DEFAULT 0');
        }
        if (!returnColumnNames.includes('typeName')) {
          await db.execute("ALTER TABLE returns ADD COLUMN typeName TEXT DEFAULT 'Standard'");
        }

        const productColumns = await db.select<any[]>("PRAGMA table_info(products)");
        const productColumnNames = productColumns.map(c => c.name);
        if (!productColumnNames.includes('buyingPrice')) {
          await db.execute('ALTER TABLE products ADD COLUMN buyingPrice REAL DEFAULT 0');
        }
        if (!productColumnNames.includes('expiryDate')) {
          await db.execute('ALTER TABLE products ADD COLUMN expiryDate TEXT');
        }
        if (!productColumnNames.includes('boxBuyingPrice')) {
          await db.execute('ALTER TABLE products ADD COLUMN boxBuyingPrice REAL DEFAULT 0');
        }
        if (!productColumnNames.includes('boxSellingPrice')) {
          await db.execute('ALTER TABLE products ADD COLUMN boxSellingPrice REAL DEFAULT 0');
        }
        if (!productColumnNames.includes('piecesPerBox')) {
          await db.execute('ALTER TABLE products ADD COLUMN piecesPerBox INTEGER DEFAULT 1');
        }
        if (!productColumnNames.includes('type')) {
          await db.execute("ALTER TABLE products ADD COLUMN type TEXT DEFAULT 'Standard'");
        }
        if (!productColumnNames.includes('imagePath')) {
          await db.execute('ALTER TABLE products ADD COLUMN imagePath TEXT');
        }
        const movementColumns = await db.select<any[]>("PRAGMA table_info(movements)");
        const movementColumnNames = movementColumns.map(c => c.name);
        if (!movementColumnNames.includes('expiryDate')) {
          await db.execute('ALTER TABLE movements ADD COLUMN expiryDate TEXT');
        }
        if (!movementColumnNames.includes('dismissed')) {
          await db.execute('ALTER TABLE movements ADD COLUMN dismissed INTEGER DEFAULT 0');
        }
        if (!movementColumnNames.includes('buyingPrice')) {
          await db.execute('ALTER TABLE movements ADD COLUMN buyingPrice REAL DEFAULT 0');
        }
        if (!movementColumnNames.includes('sellingPrice')) {
          await db.execute('ALTER TABLE movements ADD COLUMN sellingPrice REAL DEFAULT 0');
        }
        if (!movementColumnNames.includes('unitType')) {
          await db.execute('ALTER TABLE movements ADD COLUMN unitType TEXT');
        }
        if (!movementColumnNames.includes('paymentMode')) {
          await db.execute('ALTER TABLE movements ADD COLUMN paymentMode TEXT');
        }
        if (!movementColumnNames.includes('supplierName')) {
          await db.execute('ALTER TABLE movements ADD COLUMN supplierName TEXT');
        }
        if (!movementColumnNames.includes('supplierContact')) {
          await db.execute('ALTER TABLE movements ADD COLUMN supplierContact TEXT');
        }
        if (!movementColumnNames.includes('totalAmount')) {
          await db.execute('ALTER TABLE movements ADD COLUMN totalAmount REAL DEFAULT 0');
        }
        if (!movementColumnNames.includes('transferredBy')) {
          await db.execute('ALTER TABLE movements ADD COLUMN transferredBy TEXT');
        }
        if (!movementColumnNames.includes('receivedBy')) {
          await db.execute('ALTER TABLE movements ADD COLUMN receivedBy TEXT');
        }
        if (!movementColumnNames.includes('typeName')) {
          await db.execute("ALTER TABLE movements ADD COLUMN typeName TEXT DEFAULT 'Standard'");
        }

        const saleItemColumns = await db.select<any[]>("PRAGMA table_info(sale_items)");
        const saleItemColumnNames = saleItemColumns.map(c => c.name);
        if (!saleItemColumnNames.includes('itemPaymentMode')) {
          await db.execute('ALTER TABLE sale_items ADD COLUMN itemPaymentMode TEXT DEFAULT \'inherit\'');
        }
        if (!saleItemColumnNames.includes('sellingUnitType')) {
          await db.execute('ALTER TABLE sale_items ADD COLUMN sellingUnitType TEXT DEFAULT \'pieces\'');
        }
        if (!saleItemColumnNames.includes('boxQty')) {
          await db.execute('ALTER TABLE sale_items ADD COLUMN boxQty INTEGER DEFAULT 0');
        }
        if (!saleItemColumnNames.includes('pieceQty')) {
          await db.execute('ALTER TABLE sale_items ADD COLUMN pieceQty INTEGER DEFAULT 0');
        }
        if (!saleItemColumnNames.includes('boxSellingPrice')) {
          await db.execute('ALTER TABLE sale_items ADD COLUMN boxSellingPrice REAL DEFAULT 0');
        }
        if (!saleItemColumnNames.includes('typeName')) {
          await db.execute("ALTER TABLE sale_items ADD COLUMN typeName TEXT DEFAULT 'Standard'");
        }

        const salesColumns = await db.select<any[]>("PRAGMA table_info(sales)");
        const salesColumnNames = salesColumns.map(c => c.name);
        if (!salesColumnNames.includes('cashSubtype')) {
          await db.execute('ALTER TABLE sales ADD COLUMN cashSubtype TEXT DEFAULT \'hard_cash\'');
        }
        if (!salesColumnNames.includes('cashAmount')) {
          await db.execute('ALTER TABLE sales ADD COLUMN cashAmount REAL DEFAULT 0');
        }
        if (!salesColumnNames.includes('creditAmount')) {
          await db.execute('ALTER TABLE sales ADD COLUMN creditAmount REAL DEFAULT 0');
        }

        const creditorColumns = await db.select<any[]>("PRAGMA table_info(creditors)");
        const creditorColumnNames = creditorColumns.map(c => c.name);
        if (!creditorColumnNames.includes('supplierContact')) {
          await db.execute('ALTER TABLE creditors ADD COLUMN supplierContact TEXT');
        }
        if (!creditorColumnNames.includes('typeName')) {
          await db.execute("ALTER TABLE creditors ADD COLUMN typeName TEXT DEFAULT 'Standard'");
        }
      } catch (err) {
        console.error('Error running table info pragma / column additions:', err);
      }

      return db;
    });
  }
  return dbPromise;
}

// LocalStorage helpers for browser-mode fallback
function getLocalStorageItem<T>(key: string, defaultValue: T[] = []): T[] {
  if (typeof window === 'undefined') return defaultValue;
  const data = localStorage.getItem(key);
  return data ? JSON.parse(data) : defaultValue;
}

function setLocalStorageItem<T>(key: string, value: T[]): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(key, JSON.stringify(value));
}

export type PendingSyncChange = {
  id: string;
  entityType:
    | 'product'
    | 'sale'
    | 'debtor'
    | 'debtor_payment'
    | 'creditor'
    | 'creditor_payment'
    | 'purchase';
  entityId: string;
  businessId: string;
  operation: 'upsert' | 'delete';
  createdAt: string;
  lastError: string | null;
};

export type BusinessSyncRecord = {
  businessId: string;
  entityType: Exclude<PendingSyncChange['entityType'], 'product'>;
  entityId: string;
  payload: Record<string, unknown>;
  updatedAt: string;
  isDeleted: boolean;
};

function getLocalBusinessSyncRecords(): BusinessSyncRecord[] {
  return getLocalStorageItem<BusinessSyncRecord>('upshop_sync_records');
}

export async function getBusinessSyncRecords(
  businessId: string,
  entityType?: BusinessSyncRecord['entityType'],
): Promise<BusinessSyncRecord[]> {
  if (!isTauri) {
    return getLocalBusinessSyncRecords().filter(
      (record) =>
        record.businessId === businessId &&
        (!entityType || record.entityType === entityType),
    );
  }
  const db = await getDb();
  const rows = entityType
    ? await db.select<any[]>(
        `SELECT entityType, entityId, businessId, payload, updatedAt, isDeleted
         FROM business_sync_records WHERE businessId = ? AND entityType = ?`,
        [businessId, entityType],
      )
    : await db.select<any[]>(
        `SELECT entityType, entityId, businessId, payload, updatedAt, isDeleted
         FROM business_sync_records WHERE businessId = ?`,
        [businessId],
      );
  return rows.map((row) => ({
    ...row,
    payload: JSON.parse(row.payload),
    isDeleted: Boolean(row.isDeleted),
  }));
}

async function findBusinessSyncRecord(
  entityType: BusinessSyncRecord['entityType'],
  entityId: string,
): Promise<BusinessSyncRecord | null> {
  if (!isTauri) {
    return getLocalBusinessSyncRecords().find(
      (record) => record.entityType === entityType && record.entityId === entityId,
    ) ?? null;
  }
  const db = await getDb();
  const rows = await db.select<any[]>(
    `SELECT entityType, entityId, businessId, payload, updatedAt, isDeleted
     FROM business_sync_records WHERE entityType = ? AND entityId = ? LIMIT 1`,
    [entityType, entityId],
  );
  const row = rows[0];
  return row
    ? {
        ...row,
        payload: JSON.parse(row.payload),
        isDeleted: Boolean(row.isDeleted),
      }
    : null;
}

async function storeBusinessSyncRecord(record: BusinessSyncRecord): Promise<void> {
  if (!isTauri) {
    const records = getLocalBusinessSyncRecords();
    const existingIndex = records.findIndex(
      (item) =>
        item.businessId === record.businessId &&
        item.entityType === record.entityType &&
        item.entityId === record.entityId,
    );
    if (existingIndex >= 0) records[existingIndex] = record;
    else records.push(record);
    setLocalStorageItem('upshop_sync_records', records);
    return;
  }
  const db = await getDb();
  await db.execute(
    `INSERT INTO business_sync_records
     (entityType, entityId, businessId, payload, updatedAt, isDeleted)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(businessId, entityType, entityId) DO UPDATE SET
       payload = excluded.payload,
       updatedAt = excluded.updatedAt,
       isDeleted = excluded.isDeleted`,
    [
      record.entityType,
      record.entityId,
      record.businessId,
      JSON.stringify(record.payload),
      record.updatedAt,
      record.isDeleted ? 1 : 0,
    ],
  );
}

async function removeBusinessSyncRecord(
  businessId: string,
  entityType: BusinessSyncRecord['entityType'],
  entityId: string,
): Promise<void> {
  if (!isTauri) {
    setLocalStorageItem(
      'upshop_sync_records',
      getLocalBusinessSyncRecords().filter(
        (record) =>
          record.businessId !== businessId ||
          record.entityType !== entityType ||
          record.entityId !== entityId,
      ),
    );
    return;
  }
  const db = await getDb();
  await db.execute(
    'DELETE FROM business_sync_records WHERE businessId = ? AND entityType = ? AND entityId = ?',
    [businessId, entityType, entityId],
  );
}

export async function getBusinessRecordPayload(
  entityType: BusinessSyncRecord['entityType'],
  entityId: string,
  businessId: string,
): Promise<Record<string, unknown> | null> {
  if (entityType === 'sale') {
    const sale = await findSaleById(entityId);
    if (!sale) return null;
    return {
      id: sale.id,
      customerName: sale.customerName || 'Normal Customer',
      paymentMethod: sale.paymentMethod || 'cash',
      total: Number(sale.total || 0),
      amountPaid: Number(sale.amountPaid || 0),
      createdAt: sale.timestamp || sale.createdAt || new Date().toISOString(),
      dueDate: sale.dueDate || null,
      note: sale.note || '',
      items: (sale.items || []).map((item: any) => ({
        id: item.id,
        productId: item.productId,
        productName: item.name || item.productName || 'General Product',
        quantity: Number(item.quantity || 0),
        unitPrice: Number(item.price || item.unitPrice || 0),
        lineTotal: Number(item.price || item.unitPrice || 0) * Number(item.quantity || 0),
      })),
    };
  }

  if (entityType === 'creditor') {
    const creditors = await getUserCreditors(businessId);
    const creditor = creditors.find((item: any) => item.id === entityId);
    if (!creditor) return null;
    return {
      id: creditor.id,
      name: creditor.supplierName,
      contact: creditor.supplierContact || '',
      description: creditor.productName || '',
      totalAmount: Number(creditor.totalAmount || 0),
      amountPaid: Number(creditor.amountPaid || 0),
      createdAt: creditor.timestamp || new Date().toISOString(),
      dueDate: creditor.dueDate || null,
      note: creditor.note || '',
      sourceId: null,
    };
  }

  const records = await getBusinessSyncRecords(businessId, entityType);
  return records.find((record) => record.entityId === entityId)?.payload ?? null;
}

async function saveCloudSale(businessId: string, payload: Record<string, unknown>): Promise<void> {
  const saleId = String(payload.id ?? '');
  if (!saleId) throw new Error('A synced sale is missing its ID.');
  const timestamp = String(payload.createdAt ?? payload.timestamp ?? new Date().toISOString());
  const sale = {
    ...payload,
    id: saleId,
    userId: businessId,
    week: String(payload.week ?? 'Week 1'),
    total: Number(payload.total ?? 0),
    paymentMethod: String(payload.paymentMethod ?? 'cash'),
    customerName: String(payload.customerName ?? 'Normal Customer'),
    status: String(payload.status ?? (
      Number(payload.amountPaid ?? 0) >= Number(payload.total ?? 0) ? 'paid' : 'unpaid'
    )),
    dueDate: payload.dueDate ?? null,
    amountPaid: Number(payload.amountPaid ?? 0),
    dismissed: payload.dismissed ? 1 : 0,
    timestamp,
  };
  const items = Array.isArray(payload.items) ? payload.items : [];

  if (!isTauri) {
    const sales = getLocalStorageItem<any>('upshop_sales');
    const existingIndex = sales.findIndex((item) => item.id === saleId);
    if (existingIndex >= 0) sales[existingIndex] = { ...sales[existingIndex], ...sale };
    else sales.push({ ...sale, isSyncedOpeningBalance: false });
    setLocalStorageItem('upshop_sales', sales);

    const saleItems = getLocalStorageItem<any>('upshop_sale_items').filter(
      (item) => item.saleId !== saleId,
    );
    for (const value of items) {
      if (!value || typeof value !== 'object') continue;
      const item = value as Record<string, unknown>;
      saleItems.push({
        id: String(item.id ?? safeRandomUUID()),
        saleId,
        productId: String(item.productId ?? ''),
        name: String(item.productName ?? item.name ?? 'General Product'),
        price: Number(item.unitPrice ?? item.price ?? 0),
        quantity: Number(item.quantity ?? 0),
      });
    }
    setLocalStorageItem('upshop_sale_items', saleItems);
    return;
  }

  const db = await getDb();
  await db.execute(
    `INSERT INTO sales
     (id, userId, week, total, paymentMethod, customerName, status, dueDate, amountPaid, dismissed, timestamp)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       total = excluded.total,
       paymentMethod = excluded.paymentMethod,
       customerName = excluded.customerName,
       status = excluded.status,
       dueDate = excluded.dueDate,
       amountPaid = excluded.amountPaid,
       dismissed = excluded.dismissed,
       timestamp = excluded.timestamp`,
    [
      sale.id, sale.userId, sale.week, sale.total, sale.paymentMethod, sale.customerName,
      sale.status, sale.dueDate, sale.amountPaid, sale.dismissed, sale.timestamp,
    ],
  );
  await db.execute('DELETE FROM sale_items WHERE saleId = ?', [saleId]);
  for (const value of items) {
    if (!value || typeof value !== 'object') continue;
    const item = value as Record<string, unknown>;
    await db.execute(
      `INSERT INTO sale_items
       (id, saleId, productId, name, price, quantity, itemPaymentMode, sellingUnitType, boxQty, pieceQty, boxSellingPrice, typeName)
       VALUES (?, ?, ?, ?, ?, ?, 'inherit', 'pieces', 0, 0, 0, ?)`,
      [
        String(item.id ?? safeRandomUUID()),
        saleId,
        String(item.productId ?? ''),
        String(item.productName ?? item.name ?? 'General Product'),
        Number(item.unitPrice ?? item.price ?? 0),
        Number(item.quantity ?? 0),
        String(item.typeName ?? 'Standard'),
      ],
    );
  }
}

async function saveCloudCreditor(
  businessId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const creditorId = String(payload.id ?? '');
  if (!creditorId) throw new Error('A synced creditor is missing its ID.');
  const totalAmount = Number(payload.totalAmount ?? 0);
  const amountPaid = Number(payload.amountPaid ?? 0);
  const timestamp = String(payload.createdAt ?? payload.timestamp ?? new Date().toISOString());
  const creditor = {
    id: creditorId,
    userId: businessId,
    supplierName: String(payload.name ?? payload.supplierName ?? ''),
    supplierContact: String(payload.contact ?? payload.supplierContact ?? ''),
    productName: String(payload.description ?? payload.productName ?? 'Account balance'),
    typeName: 'Standard',
    quantity: 1,
    unitType: 'pieces',
    buyingPrice: totalAmount,
    totalAmount,
    amountPaid,
    paymentMode: 'credit',
    paymentDays: 0,
    dueDate: payload.dueDate ?? null,
    status: amountPaid >= totalAmount ? 'settled' : amountPaid > 0 ? 'partially_paid' : 'unpaid',
    dismissed: 0,
    timestamp,
    isManualBalance: true,
  };

  if (!isTauri) {
    const creditors = getLocalStorageItem<any>('upshop_creditors');
    const existingIndex = creditors.findIndex((item) => item.id === creditorId);
    if (existingIndex >= 0) creditors[existingIndex] = { ...creditors[existingIndex], ...creditor };
    else creditors.push(creditor);
    setLocalStorageItem('upshop_creditors', creditors);
    return;
  }
  const db = await getDb();
  await db.execute(
    `INSERT INTO creditors
     (id, userId, supplierName, supplierContact, productName, typeName, quantity, unitType,
      buyingPrice, totalAmount, amountPaid, paymentMode, paymentDays, dueDate, status, dismissed, timestamp)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       supplierName = excluded.supplierName,
       supplierContact = excluded.supplierContact,
       productName = excluded.productName,
       buyingPrice = excluded.buyingPrice,
       totalAmount = excluded.totalAmount,
       amountPaid = excluded.amountPaid,
       dueDate = excluded.dueDate,
       status = excluded.status,
       timestamp = excluded.timestamp`,
    [
      creditor.id, creditor.userId, creditor.supplierName, creditor.supplierContact,
      creditor.productName, creditor.typeName, creditor.quantity, creditor.unitType,
      creditor.buyingPrice, creditor.totalAmount, creditor.amountPaid, creditor.paymentMode,
      creditor.paymentDays, creditor.dueDate, creditor.status, creditor.dismissed, creditor.timestamp,
    ],
  );
}

export async function applyCloudBusinessRecords(
  records: BusinessSyncRecord[],
): Promise<void> {
  for (const record of records) {
    const pending = !isTauri
      ? getLocalStorageItem<PendingSyncChange>('upshop_sync_outbox').some(
          (change) =>
            change.entityType === record.entityType &&
            change.entityId === record.entityId,
        )
      : await (async () => {
          const db = await getDb();
          const rows = await db.select<any[]>(
            'SELECT id FROM sync_outbox WHERE entityType = ? AND entityId = ? LIMIT 1',
            [record.entityType, record.entityId],
          );
          return rows.length > 0;
        })();
    if (pending) continue;

    await storeBusinessSyncRecord(record);
    if (record.isDeleted) {
      if (record.entityType === 'sale') {
        if (!isTauri) {
          setLocalStorageItem(
            'upshop_sales',
            getLocalStorageItem<any>('upshop_sales').filter((sale) => sale.id !== record.entityId),
          );
          setLocalStorageItem(
            'upshop_sale_items',
            getLocalStorageItem<any>('upshop_sale_items').filter((item) => item.saleId !== record.entityId),
          );
        } else {
          const db = await getDb();
          await db.execute('DELETE FROM sales WHERE id = ?', [record.entityId]);
        }
      } else if (record.entityType === 'creditor') {
        if (!isTauri) {
          setLocalStorageItem(
            'upshop_creditors',
            getLocalStorageItem<any>('upshop_creditors').filter((creditor) => creditor.id !== record.entityId),
          );
        } else {
          const db = await getDb();
          await db.execute('DELETE FROM creditors WHERE id = ?', [record.entityId]);
        }
      }
      continue;
    }

    if (record.entityType === 'sale') {
      await saveCloudSale(record.businessId, record.payload);
    } else if (record.entityType === 'creditor') {
      await saveCloudCreditor(record.businessId, record.payload);
    }
  }
}

function requestCloudSync(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('upshop_sync_requested'));
  }
}

export async function enqueueSyncChange(
  change: Omit<PendingSyncChange, 'id' | 'createdAt' | 'lastError'>,
): Promise<void> {
  const createdAt = new Date().toISOString();
  if (!isTauri) {
    const changes = getLocalStorageItem<PendingSyncChange>('upshop_sync_outbox');
    const existingIndex = changes.findIndex(
      item => item.entityType === change.entityType && item.entityId === change.entityId,
    );
    const queuedChange: PendingSyncChange = {
      ...change,
      id: existingIndex >= 0 ? changes[existingIndex].id : safeRandomUUID(),
      createdAt,
      lastError: null,
    };
    if (existingIndex >= 0) changes[existingIndex] = queuedChange;
    else changes.push(queuedChange);
    setLocalStorageItem('upshop_sync_outbox', changes);
    requestCloudSync();
    return;
  }

  const db = await getDb();
  await db.execute(
    `INSERT INTO sync_outbox (id, entityType, entityId, businessId, operation, createdAt, lastError)
     VALUES (?, ?, ?, ?, ?, ?, NULL)
     ON CONFLICT(entityType, entityId) DO UPDATE SET
       businessId = excluded.businessId,
       operation = excluded.operation,
       createdAt = excluded.createdAt,
       lastError = NULL`,
    [safeRandomUUID(), change.entityType, change.entityId, change.businessId, change.operation, createdAt],
  );
  requestCloudSync();
}

export async function getPendingSyncChanges(): Promise<PendingSyncChange[]> {
  if (!isTauri) {
    return getLocalStorageItem<PendingSyncChange>('upshop_sync_outbox')
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  }
  const db = await getDb();
  return db.select<PendingSyncChange[]>(
    'SELECT * FROM sync_outbox ORDER BY createdAt, id',
  );
}

export async function setSyncChangeError(id: string, message: string): Promise<void> {
  if (!isTauri) {
    const changes = getLocalStorageItem<PendingSyncChange>('upshop_sync_outbox');
    const change = changes.find(item => item.id === id);
    if (change) {
      change.lastError = message;
      setLocalStorageItem('upshop_sync_outbox', changes);
    }
    return;
  }
  const db = await getDb();
  await db.execute('UPDATE sync_outbox SET lastError = ? WHERE id = ?', [message, id]);
}

export async function removeSyncChange(id: string): Promise<void> {
  if (!isTauri) {
    const changes = getLocalStorageItem<PendingSyncChange>('upshop_sync_outbox');
    setLocalStorageItem('upshop_sync_outbox', changes.filter(item => item.id !== id));
    return;
  }
  const db = await getDb();
  await db.execute('DELETE FROM sync_outbox WHERE id = ?', [id]);
}

export async function updateProductImagePath(productId: string, imagePath: string | null): Promise<void> {
  if (!isTauri) {
    const products = getLocalStorageItem<any>('upshop_products');
    const product = products.find(item => item.id === productId);
    if (!product) throw new Error('The locally saved product could not be found.');
    product.imagePath = imagePath;
    setLocalStorageItem('upshop_products', products);
    return;
  }
  const db = await getDb();
  await db.execute('UPDATE products SET imagePath = ? WHERE id = ?', [imagePath, productId]);
}

export async function findUser(email: string) {
  if (!isTauri) {
    const users = getLocalStorageItem<any>('upshop_users');
    return users.find(u => u.email.toLowerCase() === email.toLowerCase()) || null;
  }
  const db = await getDb();
  const rows = await db.select<any[]>('SELECT * FROM users WHERE email = ?', [email]);
  return rows[0] || null;
}

export async function findUserById(id: string) {
  if (!isTauri) {
    const users = getLocalStorageItem<any>('upshop_users');
    return users.find(u => u.id === id) || null;
  }
  const db = await getDb();
  const rows = await db.select<any[]>('SELECT * FROM users WHERE id = ?', [id]);
  return rows[0] || null;
}

export async function findProduct(id: string) {
  if (!isTauri) {
    const products = getLocalStorageItem<any>('upshop_products');
    return products.find(p => p.id === id) || null;
  }
  const db = await getDb();
  const rows = await db.select<any[]>('SELECT * FROM products WHERE id = ?', [id]);
  return rows[0] || null;
}

export async function applyCloudProducts(products: any[], businessId: string): Promise<void> {
  for (const product of products) {
    if (!isTauri) {
      const pending = getLocalStorageItem<PendingSyncChange>('upshop_sync_outbox').some(
        (change) => change.entityType === 'product' && change.entityId === product.id,
      );
      if (pending) continue;
      const localProducts = getLocalStorageItem<any>('upshop_products');
      const existingIndex = localProducts.findIndex((item) => item.id === product.id);
      const localProduct = {
        id: product.id,
        userId: businessId,
        name: product.name,
        category: product.category || 'General',
        type: product.type || 'Standard',
        price: Number(product.price ?? 0),
        buyingPrice: Number(product.buying_price ?? 0),
        warehouseStock: Number(product.warehouse_stock ?? 0),
        shopStock: Number(product.shop_stock ?? 0),
        minStockLevel: Number(product.min_stock_level ?? 5),
        imageUrl: product.image_url ?? null,
        imagePath: product.image_path ?? null,
        expiryDate: product.expiry_date ?? null,
        createdAt: product.created_at,
        updatedAt: product.updated_at,
      };
      if (existingIndex >= 0) {
        localProducts[existingIndex] = { ...localProducts[existingIndex], ...localProduct };
      } else {
        localProducts.push(localProduct);
      }
      setLocalStorageItem('upshop_products', localProducts);
      continue;
    }

    const db = await getDb();
    const pending = await db.select<any[]>(
      'SELECT id FROM sync_outbox WHERE entityType = ? AND entityId = ? LIMIT 1',
      ['product', product.id],
    );
    if (pending.length > 0) continue;
    await db.execute(
      `INSERT INTO products
       (id, userId, name, category, price, buyingPrice, warehouseStock, shopStock,
        minStockLevel, imageUrl, imagePath, expiryDate, type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         category = excluded.category,
         price = excluded.price,
         buyingPrice = excluded.buyingPrice,
         warehouseStock = excluded.warehouseStock,
         shopStock = excluded.shopStock,
         minStockLevel = excluded.minStockLevel,
         imageUrl = excluded.imageUrl,
         imagePath = excluded.imagePath,
         expiryDate = excluded.expiryDate,
         type = excluded.type`,
      [
        product.id, businessId, product.name, product.category || 'General',
        Number(product.price ?? 0), Number(product.buying_price ?? 0),
        Number(product.warehouse_stock ?? 0), Number(product.shop_stock ?? 0),
        Number(product.min_stock_level ?? 5), product.image_url ?? null,
        product.image_path ?? null, product.expiry_date ?? null, product.type || 'Standard',
      ],
    );
  }
}

export async function saveUser(user: any) {
  if (!isTauri) {
    const users = getLocalStorageItem<any>('upshop_users');
    const existingIndex = users.findIndex(u => u.id === user.id);
    const updatedUser = {
      ...user,
      receiptPrintingEnabled: user.receiptPrintingEnabled !== undefined ? (user.receiptPrintingEnabled ? 1 : 0) : 1,
      printerName: user.printerName || 'UPshop Thermal Receipt-58',
      printerStatus: user.printerStatus || 'Online',
      printerIp: user.printerIp || '192.168.8.100',
      receiptPaperWidth: user.receiptPaperWidth || '58mm'
    };
    if (existingIndex > -1) {
      users[existingIndex] = { ...users[existingIndex], ...updatedUser };
    } else {
      users.push(updatedUser);
    }
    setLocalStorageItem('upshop_users', users);
    return;
  }
  const db = await getDb();
  const existing = await db.select<any[]>('SELECT id FROM users WHERE id = ?', [user.id]);
  if (existing.length > 0) {
    await db.execute(
      `UPDATE users SET 
        email = ?, passwordHash = ?, fullName = ?, businessName = ?, 
        location = ?, photoUrl = ?, currentWeek = ?, revenueTarget = ?,
        motto = ?, operationPeriodMode = ?, receiptPrintingEnabled = ?,
        printerName = ?, printerStatus = ?, printerIp = ?, receiptPaperWidth = ?
       WHERE id = ?`,
      [
        user.email, user.passwordHash, user.fullName, user.businessName, 
        user.location, user.photoUrl, user.currentWeek, user.revenueTarget, 
        user.motto, user.operationPeriodMode, 
        user.receiptPrintingEnabled !== undefined ? (user.receiptPrintingEnabled ? 1 : 0) : 1, 
        user.printerName || 'UPshop Thermal Receipt-58', user.printerStatus || 'Online', 
        user.printerIp || '192.168.8.100', user.receiptPaperWidth || '58mm', user.id
      ]
    );
  } else {
    await db.execute(
      `INSERT INTO users (id, email, passwordHash, fullName, businessName, location, photoUrl, currentWeek, revenueTarget, motto, operationPeriodMode, receiptPrintingEnabled, printerName, printerStatus, printerIp, receiptPaperWidth) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        user.id, user.email, user.passwordHash, user.fullName, user.businessName, 
        user.location, user.photoUrl, user.currentWeek, user.revenueTarget, 
        user.motto, user.operationPeriodMode, 
        user.receiptPrintingEnabled !== undefined ? (user.receiptPrintingEnabled ? 1 : 0) : 1, 
        user.printerName || 'UPshop Thermal Receipt-58', user.printerStatus || 'Online', 
        user.printerIp || '192.168.8.100', user.receiptPaperWidth || '58mm'
      ]
    );
  }
}

export async function saveProduct(product: any) {
  if (!isTauri) {
    const products = getLocalStorageItem<any>('upshop_products');
    const existingIndex = products.findIndex(p => p.id === product.id);
    if (existingIndex > -1) {
      products[existingIndex] = { ...products[existingIndex], ...product };
    } else {
      products.push(product);
    }
    setLocalStorageItem('upshop_products', products);
  } else {
    const db = await getDb();
    const existing = await db.select<any[]>('SELECT id FROM products WHERE id = ?', [product.id]);
    if (existing.length > 0) {
      await db.execute(
        `UPDATE products SET
          name = ?, category = ?, price = ?, buyingPrice = ?, warehouseStock = ?,
          shopStock = ?, minStockLevel = ?, imageUrl = ?, imagePath = ?, expiryDate = ?, type = ?
         WHERE id = ?`,
        [
          product.name, product.category, product.price, product.buyingPrice || 0,
          product.warehouseStock, product.shopStock, product.minStockLevel,
          product.imageUrl, product.imagePath || null, product.expiryDate || null,
          product.type || 'Standard', product.id,
        ],
      );
    } else {
      await db.execute(
        `INSERT INTO products
         (id, userId, name, category, price, buyingPrice, warehouseStock, shopStock,
          minStockLevel, imageUrl, imagePath, expiryDate, type)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          product.id, product.userId, product.name, product.category, product.price,
          product.buyingPrice || 0, product.warehouseStock, product.shopStock,
          product.minStockLevel, product.imageUrl, product.imagePath || null,
          product.expiryDate || null, product.type || 'Standard',
        ],
      );
    }
  }

  await enqueueSyncChange({
    entityType: 'product',
    entityId: product.id,
    businessId: product.userId || '',
    operation: 'upsert',
  });
}

export async function findProductTypeById(id: string) {
  if (!isTauri) {
    const types = getLocalStorageItem<any>('upshop_product_types');
    return types.find(t => t.id === id) || null;
  }
  const db = await getDb();
  const rows = await db.select<any[]>('SELECT * FROM product_types WHERE id = ?', [id]);
  return rows[0] || null;
}

export async function getUserProductTypes(userId: string, productName?: string) {
  if (!isTauri) {
    const types = getLocalStorageItem<any>('upshop_product_types');
    return types.filter((t: any) => t.userId === userId && (!productName || t.productName.toLowerCase() === productName.toLowerCase()));
  }
  const db = await getDb();
  if (productName) {
    return db.select<any[]>('SELECT * FROM product_types WHERE userId = ? AND LOWER(productName) = LOWER(?)', [userId, productName]);
  }
  return db.select<any[]>('SELECT * FROM product_types WHERE userId = ?', [userId]);
}

export async function saveProductType(pt: any) {
  if (!isTauri) {
    const types = getLocalStorageItem<any>('upshop_product_types');
    const idx = types.findIndex((t: any) => t.id === pt.id);
    if (idx > -1) {
      types[idx] = { ...types[idx], ...pt };
    } else {
      types.push(pt);
    }
    setLocalStorageItem('upshop_product_types', types);
    return;
  }
  const db = await getDb();
  const existing = await db.select<any[]>('SELECT id FROM product_types WHERE id = ?', [pt.id]);
  if (existing.length > 0) {
    await db.execute(
      `UPDATE product_types SET productName = ?, typeName = ?, buyingPrice = ?, price = ?, warehouseStock = ?, shopStock = ?, piecesPerBox = ?, imageUrl = ?, updatedAt = ? WHERE id = ?`,
      [pt.productName, pt.typeName, pt.buyingPrice || 0, pt.price || 0, pt.warehouseStock || 0, pt.shopStock || 0, pt.piecesPerBox || 1, pt.imageUrl || null, pt.updatedAt || new Date().toISOString(), pt.id]
    );
  } else {
    await db.execute(
      `INSERT INTO product_types (id, userId, productName, typeName, buyingPrice, price, warehouseStock, shopStock, piecesPerBox, imageUrl, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [pt.id, pt.userId, pt.productName, pt.typeName, pt.buyingPrice || 0, pt.price || 0, pt.warehouseStock || 0, pt.shopStock || 0, pt.piecesPerBox || 1, pt.imageUrl || null, pt.createdAt || new Date().toISOString(), pt.updatedAt || new Date().toISOString()]
    );
  }
}

export async function deleteProductType(typeId: string) {
  if (!isTauri) {
    const types = getLocalStorageItem<any>('upshop_product_types');
    setLocalStorageItem('upshop_product_types', types.filter((t: any) => t.id !== typeId));
    return;
  }
  const db = await getDb();
  await db.execute('DELETE FROM product_types WHERE id = ?', [typeId]);
}

export async function saveCreditor(creditor: any) {
  if (!isTauri) {
    const creditors = getLocalStorageItem<any>('upshop_creditors');
    creditors.push({
      ...creditor,
      dismissed: creditor.dismissed ? 1 : 0,
      typeName: creditor.typeName || creditor.type || 'Standard'
    });
    setLocalStorageItem('upshop_creditors', creditors);
  } else {
    const db = await getDb();
    await db.execute(
      `INSERT INTO creditors (id, userId, supplierName, supplierContact, productName, typeName, quantity, unitType, buyingPrice, totalAmount, amountPaid, paymentMode, paymentDays, dueDate, status, dismissed, timestamp)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        creditor.id,
        creditor.userId,
        creditor.supplierName,
        creditor.supplierContact || null,
        creditor.productName,
        creditor.typeName || creditor.type || 'Standard',
        creditor.quantity,
        creditor.unitType || 'pieces',
        creditor.buyingPrice,
        creditor.totalAmount,
        creditor.amountPaid || 0,
        creditor.paymentMode || 'credit',
        creditor.paymentDays || 0,
        creditor.dueDate || null,
        creditor.status || 'unpaid',
        creditor.dismissed ? 1 : 0,
        creditor.timestamp
      ]
    );
  }
  await enqueueSyncChange({
    entityType: 'creditor',
    entityId: creditor.id,
    businessId: creditor.userId || '',
    operation: 'upsert',
  });
}

export async function getUserCreditors(userId: string) {
  if (!isTauri) {
    const creditors = getLocalStorageItem<any>('upshop_creditors');
    return creditors
      .filter(c => c.userId === userId)
      .map(c => ({ ...c, dismissed: !!c.dismissed }))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }
  const db = await getDb();
  const rows = await db.select<any[]>('SELECT * FROM creditors WHERE userId = ? ORDER BY timestamp DESC', [userId]);
  return rows.map(c => ({ ...c, dismissed: !!c.dismissed }));
}

export async function updateCreditorPayment(creditorId: string, amount: number) {
  if (!isTauri) {
    const creditors = getLocalStorageItem<any>('upshop_creditors');
    const idx = creditors.findIndex(c => c.id === creditorId);
    if (idx === -1) throw new Error('Creditor record not found');
    const c = creditors[idx];
    const newPaid = (c.amountPaid || 0) + amount;
    const newStatus = newPaid >= c.totalAmount ? 'settled' : (newPaid > 0 ? 'partially_paid' : 'unpaid');
    creditors[idx] = { ...c, amountPaid: newPaid, status: newStatus };
    setLocalStorageItem('upshop_creditors', creditors);
  } else {
    const db = await getDb();
    const rows = await db.select<any[]>('SELECT userId, totalAmount, amountPaid FROM creditors WHERE id = ?', [creditorId]);
    const c = rows[0];
    if (!c) throw new Error('Creditor record not found');
    const newPaid = (c.amountPaid || 0) + amount;
    const newStatus = newPaid >= c.totalAmount ? 'settled' : (newPaid > 0 ? 'partially_paid' : 'unpaid');
    await db.execute('UPDATE creditors SET amountPaid = ?, status = ? WHERE id = ?', [newPaid, newStatus, creditorId]);
    await enqueueSyncChange({
      entityType: 'creditor',
      entityId: creditorId,
      businessId: c.userId || '',
      operation: 'upsert',
    });
    return;
  }

  const updatedCreditor = getLocalStorageItem<any>('upshop_creditors').find(
    (item) => item.id === creditorId,
  );
  if (updatedCreditor) {
    await enqueueSyncChange({
      entityType: 'creditor',
      entityId: creditorId,
      businessId: updatedCreditor.userId || '',
      operation: 'upsert',
    });
  }
}

export async function dismissCreditorNotification(creditorId: string) {
  if (!isTauri) {
    const creditors = getLocalStorageItem<any>('upshop_creditors');
    const idx = creditors.findIndex(c => c.id === creditorId);
    if (idx > -1) {
      creditors[idx].dismissed = 1;
      setLocalStorageItem('upshop_creditors', creditors);
    }
    return;
  }
  const db = await getDb();
  await db.execute('UPDATE creditors SET dismissed = 1 WHERE id = ?', [creditorId]);
}

export async function deleteCreditor(creditorId: string) {
  let creditor: any;
  if (!isTauri) {
    const creditors = getLocalStorageItem<any>('upshop_creditors');
    creditor = creditors.find((item) => item.id === creditorId);
    if (!creditor) return;
    setLocalStorageItem('upshop_creditors', creditors.filter(c => c.id !== creditorId));
  } else {
    const db = await getDb();
    const rows = await db.select<any[]>('SELECT userId FROM creditors WHERE id = ?', [creditorId]);
    creditor = rows[0];
    if (!creditor) return;
    await db.execute('DELETE FROM creditors WHERE id = ?', [creditorId]);
  }
  await enqueueSyncChange({
    entityType: 'creditor',
    entityId: creditorId,
    businessId: creditor?.userId || '',
    operation: 'delete',
  });
}

export async function savePartner(partner: any) {
  if (!isTauri) {
    const partners = getLocalStorageItem<any>('upshop_partners');
    const existingIndex = partners.findIndex(p => p.id === partner.id);
    if (existingIndex > -1) {
      partners[existingIndex] = { ...partners[existingIndex], ...partner };
    } else {
      partners.push(partner);
    }
    setLocalStorageItem('upshop_partners', partners);
    return;
  }
  const db = await getDb();
  const existing = await db.select<any[]>('SELECT id FROM partners WHERE id = ?', [partner.id]);
  if (existing.length > 0) {
    await db.execute(
      'UPDATE partners SET name = ?, category = ?, contactPerson = ?, phone = ?, email = ?, location = ? WHERE id = ?',
      [partner.name, partner.category, partner.contactPerson, partner.phone, partner.email, partner.location, partner.id]
    );
  } else {
    await db.execute(
      'INSERT INTO partners (id, userId, name, category, contactPerson, phone, email, location) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [partner.id, partner.userId, partner.name, partner.category, partner.contactPerson, partner.phone, partner.email, partner.location]
    );
  }
}

export async function getUserPartners(userId: string) {
  if (!isTauri) {
    const partners = getLocalStorageItem<any>('upshop_partners');
    return partners.filter(p => p.userId === userId || !p.userId);
  }
  const db = await getDb();
  return db.select<any[]>('SELECT * FROM partners WHERE userId = ? OR userId IS NULL', [userId]);
}

export async function deletePartner(partnerId: string) {
  if (!isTauri) {
    const partners = getLocalStorageItem<any>('upshop_partners');
    setLocalStorageItem('upshop_partners', partners.filter(p => p.id !== partnerId));
    return;
  }
  const db = await getDb();
  await db.execute('DELETE FROM partners WHERE id = ?', [partnerId]);
}

export async function saveMovement(movement: any) {
  if (!isTauri) {
    const movements = getLocalStorageItem<any>('upshop_movements');
    movements.push({
      ...movement,
      typeName: movement.typeName || movement.type_name || 'Standard',
      dismissed: movement.dismissed ? 1 : 0
    });
    setLocalStorageItem('upshop_movements', movements);
    return;
  }
  const db = await getDb();
  await db.execute(
    `INSERT INTO movements (id, userId, productName, quantity, type, destination, week, timestamp, expiryDate, dismissed, typeName) 
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [movement.id, movement.userId, movement.productName, movement.quantity, movement.type, movement.destination, movement.week, movement.timestamp, movement.expiryDate || null, movement.dismissed ? 1 : 0, movement.typeName || movement.type_name || 'Standard']
  );
  // Adjust product_types stocks if applicable
  try {
    const tname = movement.typeName || movement.type_name || 'Standard'
    const rows = await db.select<any[]>('SELECT id, warehouseStock, shopStock FROM product_types WHERE userId = ? AND productName = ? AND typeName = ?', [movement.userId, movement.productName, tname])
    if (rows.length > 0) {
      const pt = rows[0]
      let newWh = pt.warehouseStock || 0
      let newShop = pt.shopStock || 0
      const q = Number(movement.quantity || 0)
      if (movement.type === 'transfer') {
        if (movement.destination === 'shop' || movement.destination === 'Shop Floor' || movement.destination === 'shop_floor') {
          newWh = Math.max(0, newWh - q)
          newShop = newShop + q
        } else if (movement.destination === 'warehouse') {
          newWh = newWh + q
          newShop = Math.max(0, newShop - q)
        }
      } else if (movement.type === 'collection' || movement.type === 'purchase') {
        if (movement.destination === 'warehouse') newWh = newWh + q
        else newShop = newShop + q
      } else if (movement.type === 'expiry_loss' || movement.type === 'loss') {
        // assume loss reduces shop stock
        newShop = Math.max(0, newShop - q)
      }
      await db.execute('UPDATE product_types SET warehouseStock = ?, shopStock = ?, updatedAt = ? WHERE id = ?', [newWh, newShop, new Date().toISOString(), pt.id])
    }
  } catch (e) {
    console.error('Failed to adjust product_types stocks for movement', e)
  }
}

export async function saveSale(sale: any, items?: any[]) {
  if (!isTauri) {
    const sales = getLocalStorageItem<any>('upshop_sales');
    const sale_items = getLocalStorageItem<any>('upshop_sale_items');
    const newSale = {
      ...sale,
      dismissed: sale.dismissed ? 1 : 0
    };
    sales.push(newSale);
    setLocalStorageItem('upshop_sales', sales);

    if (items && Array.isArray(items)) {
      for (const item of items) {
        const itemId = safeRandomUUID();
        const resolvedName = item.name || item.productName || item.title || 'General Product';
        sale_items.push({
          id: itemId,
          saleId: sale.id,
          productId: item.id || safeRandomUUID(),
          name: resolvedName,
          price: item.customPrice || item.price || 0,
          quantity: item.quantity || 1,
          itemPaymentMode: item.itemPaymentMode || 'inherit',
          sellingUnitType: item.sellingUnitType || 'pieces',
          boxQty: item.boxQty || 0,
          pieceQty: item.pieceQty || 0,
          boxSellingPrice: item.boxSellingPrice || 0
        });
      }
      setLocalStorageItem('upshop_sale_items', sale_items);
    }
    await enqueueSyncChange({
      entityType: 'sale',
      entityId: sale.id,
      businessId: sale.userId || '',
      operation: 'upsert',
    });
    return;
  }
  const db = await getDb();
  await db.execute(
    `INSERT INTO sales (id, userId, week, total, paymentMethod, customerName, status, dueDate, amountPaid, dismissed, timestamp) 
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      sale.id, 
      sale.userId, 
      sale.week, 
      sale.total, 
      sale.paymentMethod || 'cash', 
      sale.customerName || 'Normal Customer', 
      sale.status || 'paid', 
      sale.dueDate || null, 
      sale.amountPaid || 0,
      sale.dismissed ? 1 : 0,
      sale.timestamp
    ]
  );

  if (items && Array.isArray(items)) {
    for (const item of items) {
      const itemId = safeRandomUUID();
      const resolvedName = item.name || item.productName || item.title || 'General Product';
      await db.execute(
        `INSERT INTO sale_items (id, saleId, productId, name, price, quantity, itemPaymentMode, sellingUnitType, boxQty, pieceQty, boxSellingPrice, typeName) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [itemId, sale.id, item.id || safeRandomUUID(), resolvedName, item.customPrice || item.price || 0, item.quantity || 1, item.itemPaymentMode || 'inherit', item.sellingUnitType || 'pieces', item.boxQty || 0, item.pieceQty || 0, item.boxSellingPrice || 0, item.typeName || item.type || 'Standard']
      );
    }
    // After inserting sale items, deduct stock from product_types where applicable
    try {
      for (const item of items) {
        const tname = item.typeName || item.type || 'Standard'
        const rows = await db.select<any[]>('SELECT id, shopStock FROM product_types WHERE userId = ? AND productName = ? AND typeName = ?', [sale.userId, item.name || item.productName || item.title, tname])
        if (rows.length > 0) {
          const pt = rows[0]
          const deduct = Number(item.quantity || 0)
          const newShop = Math.max(0, (pt.shopStock || 0) - deduct)
          await db.execute('UPDATE product_types SET shopStock = ?, updatedAt = ? WHERE id = ?', [newShop, new Date().toISOString(), pt.id])
        }
      }
    } catch (e) {
      console.error('Failed to deduct product_types stock for sale', e)
    }
  }
  await enqueueSyncChange({
    entityType: 'sale',
    entityId: sale.id,
    businessId: sale.userId || '',
    operation: 'upsert',
  });
}

export async function getUserProducts(userId: string) {
  if (!isTauri) {
    const products = getLocalStorageItem<any>('upshop_products');
    return products.filter(p => p.userId === userId);
  }
  const db = await getDb();
  return db.select<any[]>('SELECT * FROM products WHERE userId = ?', [userId]);
}

export async function dismissExpiredStock(productId: string, qtyToDismiss: number, lossAmount: number) {
  if (!isTauri) {
    const products = getLocalStorageItem<any>('upshop_products');
    const idx = products.findIndex(p => p.id === productId);
    if (idx > -1) {
      const p = products[idx];
      const newShopStock = Math.max(0, (p.shopStock || 0) - qtyToDismiss);
      products[idx] = {
        ...p,
        shopStock: newShopStock,
        expiryDismissed: 1
      };
      setLocalStorageItem('upshop_products', products);

      // Record movement loss
      const movements = getLocalStorageItem<any>('upshop_movements');
      movements.push({
        id: safeRandomUUID(),
        userId: p.userId,
        productName: p.name,
        quantity: qtyToDismiss,
        type: 'expiry_loss',
        destination: 'Internal Loss',
        totalAmount: lossAmount,
        week: 'Active',
        timestamp: new Date().toISOString()
      });
      setLocalStorageItem('upshop_movements', movements);
    }
    return;
  }
  const db = await getDb();
  const rows = await db.select<any[]>('SELECT * FROM products WHERE id = ?', [productId]);
  const p = rows[0];
  if (p) {
    const newShopStock = Math.max(0, (p.shopStock || 0) - qtyToDismiss);
    await db.execute('UPDATE products SET shopStock = ?, expiryDismissed = 1 WHERE id = ?', [newShopStock, productId]);
    await db.execute(
      `INSERT INTO movements (id, userId, productName, quantity, type, destination, week, timestamp) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [safeRandomUUID(), p.userId, p.name, qtyToDismiss, 'expiry_loss', 'Internal Loss', 'Active', new Date().toISOString()]
    );
  }
}

export async function dismissExpiredBatch(movementId: string, productId: string, qtyToDismiss: number, lossAmount: number) {
  if (!isTauri) {
    const movements = getLocalStorageItem<any>('upshop_movements');
    const mIdx = movements.findIndex(m => m.id === movementId);
    let prodName = '';
    if (mIdx > -1) {
      movements[mIdx].dismissed = 1;
      prodName = movements[mIdx].productName;
      setLocalStorageItem('upshop_movements', movements);
    }
    const products = getLocalStorageItem<any>('upshop_products');
    const pIdx = products.findIndex(p => p.id === productId || (prodName && p.name?.toLowerCase() === prodName.toLowerCase()));
    if (pIdx > -1) {
      const p = products[pIdx];
      const newShopStock = Math.max(0, (p.shopStock || 0) - qtyToDismiss);
      products[pIdx] = { ...p, shopStock: newShopStock };
      setLocalStorageItem('upshop_products', products);

      // Record movement loss
      movements.push({
        id: safeRandomUUID(),
        userId: p.userId,
        productName: p.name,
        quantity: qtyToDismiss,
        type: 'expiry_loss',
        destination: 'Internal Loss',
        totalAmount: lossAmount,
        week: 'Active',
        timestamp: new Date().toISOString()
      });
      setLocalStorageItem('upshop_movements', movements);
    }
    return;
  }
  const db = await getDb();
  await db.execute('UPDATE movements SET dismissed = 1 WHERE id = ?', [movementId]);
  if (productId) {
    const rows = await db.select<any[]>('SELECT * FROM products WHERE id = ?', [productId]);
    const p = rows[0];
    if (p) {
      const newShopStock = Math.max(0, (p.shopStock || 0) - qtyToDismiss);
      await db.execute('UPDATE products SET shopStock = ? WHERE id = ?', [newShopStock, productId]);
      await db.execute(
        `INSERT INTO movements (id, userId, productName, quantity, type, destination, week, timestamp) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [safeRandomUUID(), p.userId, p.name, qtyToDismiss, 'expiry_loss', 'Internal Loss', 'Active', new Date().toISOString()]
      );
    }
  }
}

export async function ignoreExpiryAlert(productId: string) {
  if (!isTauri) {
    const products = getLocalStorageItem<any>('upshop_products');
    const idx = products.findIndex(p => p.id === productId);
    if (idx > -1) {
      products[idx].expiryIgnored = 1;
      setLocalStorageItem('upshop_products', products);
    }
    return;
  }
  const db = await getDb();
  await db.execute('UPDATE products SET expiryIgnored = 1 WHERE id = ?', [productId]);
}

export async function getUserMovements(userId: string) {
  if (!isTauri) {
    const movements = getLocalStorageItem<any>('upshop_movements');
    return movements
      .filter(m => m.userId === userId)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }
  const db = await getDb();
  return db.select<any[]>('SELECT * FROM movements WHERE userId = ? ORDER BY timestamp DESC', [userId]);
}

function normalizeSaleItems(items: unknown): Record<string, unknown>[] {
  if (!Array.isArray(items)) return [];
  return items.flatMap((item): Record<string, unknown>[] => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const saleItem = item as Record<string, unknown>;
    const name = typeof saleItem.name === 'string' && saleItem.name.trim()
      ? saleItem.name
      : typeof saleItem.productName === 'string' && saleItem.productName.trim()
        ? saleItem.productName
        : 'General Product';
    const price = Number(saleItem.price ?? saleItem.unitPrice ?? 0);
    const quantity = Number(saleItem.quantity ?? 0);
    return [{
      ...saleItem,
      name,
      price: Number.isFinite(price) ? price : 0,
      quantity: Number.isFinite(quantity) ? quantity : 0,
    }];
  });
}

export async function getUserSales(userId: string) {
  const getOpeningBalances = async () => {
    const records = !isTauri
      ? getLocalBusinessSyncRecords().filter((record) => record.businessId === userId)
      : await getBusinessSyncRecords(userId, 'debtor');
    return records
      .filter(
        (record) =>
          record.entityType === 'debtor' &&
          !record.isDeleted &&
          !record.payload.sourceId,
      )
      .map((record) => {
        const total = Number(record.payload.totalAmount ?? 0);
        const amountPaid = Number(record.payload.amountPaid ?? 0);
        return {
          id: record.entityId,
          userId,
          week: 'Opening balance',
          total,
          paymentMethod: 'credit',
          customerName: String(record.payload.name ?? 'Customer'),
          status: amountPaid >= total ? 'paid' : 'unpaid',
          dueDate: record.payload.dueDate ?? null,
          amountPaid,
          dismissed: false,
          timestamp: String(record.payload.createdAt ?? record.updatedAt),
          items: [],
          isOpeningBalance: true,
        };
      });
  };

  if (!isTauri) {
    const sales = getLocalStorageItem<any>('upshop_sales');
    const sale_items = getLocalStorageItem<any>('upshop_sale_items');
    const userSales = sales
      .filter(s => s.userId === userId)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    for (const sale of userSales) {
      const items = !sale.items || sale.items.length === 0
        ? sale_items
          .filter(si => si.saleId === sale.id && si.quantity > 0)
          .map(si => ({ ...si, name: si.name || si.productName || 'General Product' }))
        : sale.items;
      sale.items = normalizeSaleItems(items);
      sale.dismissed = !!sale.dismissed;
    }
    return [
      ...userSales,
      ...(await getOpeningBalances()),
    ].sort((left, right) => new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime());
  }
  const db = await getDb();
  const sales = await db.select<any[]>('SELECT * FROM sales WHERE userId = ? ORDER BY timestamp DESC', [userId]);
  
  if (sales.length > 0) {
    const allSaleItems = await db.select<any[]>(
      `SELECT si.* FROM sale_items si JOIN sales s ON si.saleId = s.id WHERE s.userId = ? AND si.quantity > 0`,
      [userId]
    );
    const itemsMap = new Map<string, any[]>();
    for (const item of allSaleItems) {
      if (!itemsMap.has(item.saleId)) {
        itemsMap.set(item.saleId, []);
      }
      itemsMap.get(item.saleId)!.push({
        ...item,
        name: item.name || item.productName || 'General Product'
      });
    }
    for (const sale of sales) {
      sale.items = normalizeSaleItems(itemsMap.get(sale.id) || []);
      sale.dismissed = !!sale.dismissed;
    }
  }
  return [
    ...sales,
    ...(await getOpeningBalances()),
  ].sort((left, right) => new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime());
}

export async function saveOrder(order: any) {
  const itemsJson = typeof order.items === 'string' ? order.items : JSON.stringify(order.items || []);
  if (!isTauri) {
    const orders = getLocalStorageItem<any>('upshop_orders');
    orders.push({
      ...order,
      items: order.items || []
    });
    setLocalStorageItem('upshop_orders', orders);
    return;
  }
  const db = await getDb();
  await db.execute(
    `INSERT INTO orders (id, userId, week, total, paymentMethod, cashSubtype, cashAmount, creditAmount, customerName, status, dueDate, timestamp, items) 
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      order.id,
      order.userId,
      order.week,
      order.total,
      order.paymentMethod || 'cash',
      order.cashSubtype || 'hard_cash',
      order.cashAmount || 0,
      order.creditAmount || 0,
      order.customerName || 'Normal Customer',
      order.status || 'pending',
      order.dueDate || null,
      order.timestamp,
      itemsJson
    ]
  );
}

export async function getUserOrders(userId: string) {
  if (!isTauri) {
    const orders = getLocalStorageItem<any>('upshop_orders');
    return orders
      .filter(o => o.userId === userId)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }
  const db = await getDb();
  const rows = await db.select<any[]>('SELECT * FROM orders WHERE userId = ? ORDER BY timestamp DESC', [userId]);
  return rows.map(o => {
    let parsedItems = [];
    try {
      parsedItems = typeof o.items === 'string' ? JSON.parse(o.items) : (o.items || []);
    } catch (e) {
      parsedItems = [];
    }
    return {
      ...o,
      items: parsedItems
    };
  });
}

export async function updateOrderStatus(orderId: string, status: string) {
  if (!isTauri) {
    const orders = getLocalStorageItem<any>('upshop_orders');
    const idx = orders.findIndex(o => o.id === orderId);
    if (idx > -1) {
      orders[idx].status = status;
      setLocalStorageItem('upshop_orders', orders);
    }
    return;
  }
  const db = await getDb();
  await db.execute('UPDATE orders SET status = ? WHERE id = ?', [status, orderId]);
}

export async function updateDebtorPayment(saleId: string, amount: number) {
  const validAmount = Math.abs(amount || 0);
  const openingBalance = await findBusinessSyncRecord('debtor', saleId);
  if (openingBalance && !openingBalance.payload.sourceId && !openingBalance.isDeleted) {
    const total = Number(openingBalance.payload.totalAmount ?? 0);
    const amountPaid = Math.min(total, Number(openingBalance.payload.amountPaid ?? 0) + validAmount);
    await storeBusinessSyncRecord({
      ...openingBalance,
      payload: { ...openingBalance.payload, amountPaid },
      updatedAt: new Date().toISOString(),
    });
    await enqueueSyncChange({
      entityType: 'debtor',
      entityId: saleId,
      businessId: openingBalance.businessId,
      operation: 'upsert',
    });
    return;
  }

  if (!isTauri) {
    const sales = getLocalStorageItem<any>('upshop_sales');
    const saleIndex = sales.findIndex(s => s.id === saleId);
    if (saleIndex === -1) throw new Error('Sale not found');
    
    const sale = sales[saleIndex];
    const newAmountPaid = Math.min(sale.total || 0, (sale.amountPaid || 0) + validAmount);
    const newStatus = newAmountPaid >= (sale.total || 0) ? 'paid' : 'unpaid';
    
    sales[saleIndex] = {
      ...sale,
      amountPaid: newAmountPaid,
      status: newStatus
    };
    setLocalStorageItem('upshop_sales', sales);
    await enqueueSyncChange({
      entityType: 'sale',
      entityId: saleId,
      businessId: sale.userId || '',
      operation: 'upsert',
    });
    return;
  }
  const db = await getDb();
  const sales = await db.select<any[]>('SELECT userId, total, amountPaid FROM sales WHERE id = ?', [saleId]);
  const sale = sales[0];
  if (!sale) throw new Error('Sale not found');
  
  const newAmountPaid = Math.min(sale.total || 0, (sale.amountPaid || 0) + validAmount);
  const newStatus = newAmountPaid >= (sale.total || 0) ? 'paid' : 'unpaid';
  
  await db.execute(
    'UPDATE sales SET amountPaid = ?, status = ? WHERE id = ?',
    [newAmountPaid, newStatus, saleId]
  );
  await enqueueSyncChange({
    entityType: 'sale',
    entityId: saleId,
    businessId: sale.userId || '',
    operation: 'upsert',
  });
}

export async function dismissDebtorNotification(saleId: string) {
  if (!isTauri) {
    const sales = getLocalStorageItem<any>('upshop_sales');
    const saleIndex = sales.findIndex(s => s.id === saleId);
    if (saleIndex > -1) {
      sales[saleIndex].dismissed = 1;
      setLocalStorageItem('upshop_sales', sales);
    }
    return;
  }
  const db = await getDb();
  await db.execute('UPDATE sales SET dismissed = 1 WHERE id = ?', [saleId]);
}

export async function saveReturn(returnEntry: any) {
  if (!isTauri) {
    const returns = getLocalStorageItem<any>('upshop_returns');
    const newReturn = {
      ...returnEntry,
      dismissed: returnEntry.dismissed ? 1 : 0,
      typeName: returnEntry.typeName || returnEntry.type || null
    };
    returns.push(newReturn);
    setLocalStorageItem('upshop_returns', returns);
    return;
  }
  const db = await getDb();
  await db.execute(
    `INSERT INTO returns (id, userId, saleId, productName, typeName, quantity, amount, reason, status, dismissed, timestamp) 
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      returnEntry.id,
      returnEntry.userId,
      returnEntry.saleId,
      returnEntry.productName,
      returnEntry.typeName || returnEntry.type || null,
      returnEntry.quantity,
      returnEntry.amount,
      returnEntry.reason || null,
      returnEntry.status || 'reinstated',
      returnEntry.dismissed ? 1 : 0,
      returnEntry.timestamp
    ]
  );
  // Adjust product_types stock according to return type
  try {
    const tname = returnEntry.typeName || returnEntry.type || 'Standard'
    const rows = await db.select<any[]>('SELECT id, shopStock FROM product_types WHERE userId = ? AND productName = ? AND typeName = ?', [returnEntry.userId, returnEntry.productName, tname])
    if (rows.length > 0) {
      const pt = rows[0]
      if (returnEntry.returnType === 'outwards') {
        const newShop = Math.max(0, (pt.shopStock || 0) - Number(returnEntry.quantity || 0))
        await db.execute('UPDATE product_types SET shopStock = ?, updatedAt = ? WHERE id = ?', [newShop, new Date().toISOString(), pt.id])
      } else if (returnEntry.status === 'reinstated' || returnEntry.returnType === 'inwards') {
        const newShop = (pt.shopStock || 0) + Number(returnEntry.quantity || 0)
        await db.execute('UPDATE product_types SET shopStock = ?, updatedAt = ? WHERE id = ?', [newShop, new Date().toISOString(), pt.id])
      }
    }
  } catch (e) {
    console.error('Failed to adjust product_types for return', e)
  }
}

export async function getUserReturns(userId: string) {
  if (!isTauri) {
    const returns = getLocalStorageItem<any>('upshop_returns');
    return returns
      .filter(r => r.userId === userId)
      .map(r => ({ ...r, dismissed: !!r.dismissed }))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }
  const db = await getDb();
  const returns = await db.select<any[]>('SELECT * FROM returns WHERE userId = ? ORDER BY timestamp DESC', [userId]);
  return returns.map(r => ({ ...r, dismissed: !!r.dismissed }));
}

export async function dismissReturnNotification(returnId: string) {
  if (!isTauri) {
    const returns = getLocalStorageItem<any>('upshop_returns');
    const idx = returns.findIndex(r => r.id === returnId);
    if (idx > -1) {
      returns[idx].dismissed = 1;
      setLocalStorageItem('upshop_returns', returns);
    }
    return;
  }
  const db = await getDb();
  await db.execute('UPDATE returns SET dismissed = 1 WHERE id = ?', [returnId]);
}

export async function resetDatabaseKeepingProducts(userId: string) {
  if (!isTauri) {
    const returns = getLocalStorageItem<any>('upshop_returns') || [];
    const sales = getLocalStorageItem<any>('upshop_sales') || [];
    const sale_items = getLocalStorageItem<any>('upshop_sale_items') || [];
    const movements = getLocalStorageItem<any>('upshop_movements') || [];
    
    // Find all user sales
    const userSales = sales.filter((s: any) => s.userId === userId);
    
    // Unpaid debtors sales
    const unpaidDebtors = userSales.filter((s: any) => s.paymentMethod === 'credit' && s.status === 'unpaid');
    
    // Sort all user sales by timestamp descending
    const sortedUserSales = [...userSales].sort((a: any, b: any) => {
      return new Date(b.timestamp || b.createdAt).getTime() - new Date(a.timestamp || a.createdAt).getTime();
    });
    
    // Last 200 transactions
    const last200 = sortedUserSales.slice(0, 200);
    
    // Combine both: keptSalesIds
    const keptSalesMap = new Map();
    unpaidDebtors.forEach((s: any) => keptSalesMap.set(s.id, s));
    last200.forEach((s: any) => keptSalesMap.set(s.id, s));
    const keptSalesIds = Array.from(keptSalesMap.keys());
    
    // Filter sales to keep only non-user sales OR user sales that are kept
    const remainingSales = sales.filter((s: any) => s.userId !== userId || keptSalesMap.has(s.id));
    
    // Filter sale_items to keep only items for the remainingSales
    const remainingSalesIds = remainingSales.map((s: any) => s.id);
    const remainingSaleItems = sale_items.filter((si: any) => remainingSalesIds.includes(si.saleId));
    
    // Filter returns: keep if it's not the user's OR it's linked to a remaining sales ID
    const remainingReturns = returns.filter((r: any) => r.userId !== userId || remainingSalesIds.includes(r.saleId));
    
    // Delete all user movements
    const remainingMovements = movements.filter((m: any) => m.userId !== userId);

    setLocalStorageItem('upshop_returns', remainingReturns);
    setLocalStorageItem('upshop_sales', remainingSales);
    setLocalStorageItem('upshop_sale_items', remainingSaleItems);
    setLocalStorageItem('upshop_movements', remainingMovements);
    return;
  }
  const db = await getDb();
  const keptSales = await db.select<any[]>(
    `SELECT id FROM sales WHERE userId = ? AND paymentMethod = 'credit' AND status = 'unpaid'
     UNION
     SELECT id FROM (SELECT id FROM sales WHERE userId = ? ORDER BY timestamp DESC LIMIT 200)`,
    [userId, userId]
  );
  const keptIds = keptSales.map(s => s.id);

  if (keptIds.length === 0) {
    await db.execute('DELETE FROM returns WHERE userId = ?', [userId]);
    await db.execute('DELETE FROM sale_items WHERE saleId IN (SELECT id FROM sales WHERE userId = ?)', [userId]);
    await db.execute('DELETE FROM sales WHERE userId = ?', [userId]);
  } else {
    const placeholders = keptIds.map(() => '?').join(',');
    await db.execute(`DELETE FROM returns WHERE userId = ? AND saleId NOT IN (${placeholders})`, [userId, ...keptIds]);
    await db.execute(`DELETE FROM sale_items WHERE saleId IN (SELECT id FROM sales WHERE userId = ?) AND saleId NOT IN (${placeholders})`, [userId, ...keptIds]);
    await db.execute(`DELETE FROM sales WHERE userId = ? AND id NOT IN (${placeholders})`, [userId, ...keptIds]);
  }
  await db.execute('DELETE FROM movements WHERE userId = ?', [userId]);
}

export async function wipeAllData() {
  if (!isTauri) {
    setLocalStorageItem('upshop_returns', []);
    setLocalStorageItem('upshop_sale_items', []);
    setLocalStorageItem('upshop_sales', []);
    setLocalStorageItem('upshop_movements', []);
    setLocalStorageItem('upshop_products', []);
    setLocalStorageItem('upshop_users', []);
    return;
  }
  const db = await getDb();
  await db.execute('DELETE FROM returns');
  await db.execute('DELETE FROM sale_items');
  await db.execute('DELETE FROM sales');
  await db.execute('DELETE FROM movements');
  await db.execute('DELETE FROM products');
  await db.execute('DELETE FROM users');
}

export async function deleteUserAndData(userId: string) {
  if (!isTauri) {
    const users = getLocalStorageItem<any>('upshop_users');
    const mainUser = users.find(u => u.id === userId);
    // Find all linked agent user IDs
    const linkedAgentIds = users
      .filter(u => u.adminId === userId || (mainUser && u.businessName === mainUser.businessName && u.role === 'agent'))
      .map(u => u.id);
    
    const allUserIdsToDelete = [userId, ...linkedAgentIds];

    setLocalStorageItem('upshop_users', users.filter(u => !allUserIdsToDelete.includes(u.id)));

    const products = getLocalStorageItem<any>('upshop_products');
    setLocalStorageItem('upshop_products', products.filter(p => !allUserIdsToDelete.includes(p.userId)));

    const movements = getLocalStorageItem<any>('upshop_movements');
    setLocalStorageItem('upshop_movements', movements.filter(m => !allUserIdsToDelete.includes(m.userId)));

    const sales = getLocalStorageItem<any>('upshop_sales');
    const userSales = sales.filter(s => allUserIdsToDelete.includes(s.userId));
    const userSaleIds = userSales.map(s => s.id);
    setLocalStorageItem('upshop_sales', sales.filter(s => !allUserIdsToDelete.includes(s.userId)));

    const sale_items = getLocalStorageItem<any>('upshop_sale_items');
    setLocalStorageItem('upshop_sale_items', sale_items.filter(si => !userSaleIds.includes(si.saleId)));

    const returns = getLocalStorageItem<any>('upshop_returns');
    setLocalStorageItem('upshop_returns', returns.filter(r => !allUserIdsToDelete.includes(r.userId)));

    const creditors = getLocalStorageItem<any>('upshop_creditors');
    setLocalStorageItem('upshop_creditors', creditors.filter(c => !allUserIdsToDelete.includes(c.userId)));
    return;
  }
  const db = await getDb();
  await db.execute('DELETE FROM creditors WHERE userId = ? OR userId IN (SELECT id FROM users WHERE adminId = ?)', [userId, userId]);
  await db.execute('DELETE FROM returns WHERE userId = ? OR userId IN (SELECT id FROM users WHERE adminId = ?)', [userId, userId]);
  await db.execute('DELETE FROM sale_items WHERE saleId IN (SELECT id FROM sales WHERE userId = ? OR userId IN (SELECT id FROM users WHERE adminId = ?))', [userId, userId]);
  await db.execute('DELETE FROM sales WHERE userId = ? OR userId IN (SELECT id FROM users WHERE adminId = ?)', [userId, userId]);
  await db.execute('DELETE FROM movements WHERE userId = ? OR userId IN (SELECT id FROM users WHERE adminId = ?)', [userId, userId]);
  await db.execute('DELETE FROM products WHERE userId = ? OR userId IN (SELECT id FROM users WHERE adminId = ?)', [userId, userId]);
  await db.execute('DELETE FROM users WHERE id = ? OR adminId = ?', [userId, userId]);
}

export async function getAllUsers() {
  if (!isTauri) {
    return getLocalStorageItem<any>('upshop_users');
  }
  const db = await getDb();
  return db.select<any[]>('SELECT * FROM users');
}

export async function findSaleById(id: string) {
  if (!isTauri) {
    const sales = getLocalStorageItem<any>('upshop_sales');
    const sale = sales.find(s => s.id === id) || null;
    if (sale) {
      const sale_items = getLocalStorageItem<any>('upshop_sale_items');
      sale.items = sale_items.filter(si => si.saleId === sale.id && si.quantity > 0);
    }
    return sale;
  }
  const db = await getDb();
  const rows = await db.select<any[]>('SELECT * FROM sales WHERE id = ?', [id]);
  const sale = rows[0] || null;
  if (sale) {
    sale.items = await db.select<any[]>('SELECT * FROM sale_items WHERE saleId = ? AND quantity > 0', [sale.id]);
    sale.dismissed = !!sale.dismissed;
  }
  return sale;
}

export async function updateSale(sale: any) {
  if (!isTauri) {
    const sales = getLocalStorageItem<any>('upshop_sales');
    const idx = sales.findIndex(s => s.id === sale.id);
    if (idx > -1) {
      sales[idx] = { ...sales[idx], ...sale, dismissed: sale.dismissed ? 1 : 0 };
      setLocalStorageItem('upshop_sales', sales);
    }
    return;
  }
  const db = await getDb();
  await db.execute(
    `UPDATE sales SET 
      total = ?, 
      amountPaid = ?, 
      status = ?, 
      dismissed = ? 
     WHERE id = ?`,
    [
      sale.total,
      sale.amountPaid,
      sale.status,
      sale.dismissed ? 1 : 0,
      sale.id
    ]
  );
}

export async function updateSaleItemQuantity(saleId: string, productId: string, productName: string, returnedQty: number) {
  if (!isTauri) {
    const sale_items = getLocalStorageItem<any>('upshop_sale_items');
    const item = sale_items.find(si => si.saleId === saleId && (si.productId === productId || si.name === productName));
    if (item) {
      item.quantity = Math.max(0, item.quantity - returnedQty);
      setLocalStorageItem('upshop_sale_items', sale_items);
    }
    return;
  }
  const db = await getDb();
  let rows = await db.select<any[]>('SELECT id, quantity FROM sale_items WHERE saleId = ? AND productId = ?', [saleId, productId]);
  if (rows.length === 0) {
    rows = await db.select<any[]>('SELECT id, quantity FROM sale_items WHERE saleId = ? AND name = ?', [saleId, productName]);
  }
  const item = rows[0];
  if (item) {
    const newQty = Math.max(0, item.quantity - returnedQty);
    await db.execute('UPDATE sale_items SET quantity = ? WHERE id = ?', [newQty, item.id]);
  }
}

export async function saveAgent(agent: any) {
  if (!isTauri) {
    const agents = getLocalStorageItem<any>('upshop_agents');
    const idx = agents.findIndex(a => a.id === agent.id);
    if (idx > -1) {
      agents[idx] = { ...agents[idx], ...agent };
    } else {
      agents.push(agent);
    }
    setLocalStorageItem('upshop_agents', agents);
    return;
  }
  const db = await getDb();
  const existing = await db.select<any[]>('SELECT id FROM agents WHERE id = ?', [agent.id]);
  if (existing.length > 0) {
    await db.execute(
      'UPDATE agents SET username = ?, passwordHash = ?, fullName = ?, status = ? WHERE id = ?',
      [agent.username, agent.passwordHash, agent.fullName, agent.status || 'Active', agent.id]
    );
  } else {
    await db.execute(
      'INSERT INTO agents (id, adminId, username, passwordHash, fullName, status, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [agent.id, agent.adminId, agent.username, agent.passwordHash, agent.fullName, agent.status || 'Active', agent.createdAt]
    );
  }
}

export async function getAdminAgents(adminId: string) {
  if (!isTauri) {
    const agents = getLocalStorageItem<any>('upshop_agents');
    return agents.filter(a => a.adminId === adminId);
  }
  const db = await getDb();
  return db.select<any[]>('SELECT * FROM agents WHERE adminId = ? ORDER BY createdAt DESC', [adminId]);
}

export async function findAgentByUsername(username: string) {
  if (!isTauri) {
    const agents = getLocalStorageItem<any>('upshop_agents');
    return agents.find(a => a.username.toLowerCase() === username.toLowerCase()) || null;
  }
  const db = await getDb();
  const rows = await db.select<any[]>('SELECT * FROM agents WHERE LOWER(username) = LOWER(?)', [username]);
  return rows[0] || null;
}

export async function findAgentById(id: string) {
  if (!isTauri) {
    const agents = getLocalStorageItem<any>('upshop_agents');
    return agents.find(a => a.id === id) || null;
  }
  const db = await getDb();
  const rows = await db.select<any[]>('SELECT * FROM agents WHERE id = ?', [id]);
  return rows[0] || null;
}

export async function deleteAgent(agentId: string) {
  if (!isTauri) {
    const agents = getLocalStorageItem<any>('upshop_agents');
    setLocalStorageItem('upshop_agents', agents.filter(a => a.id !== agentId));
    return;
  }
  const db = await getDb();
  await db.execute('DELETE FROM agents WHERE id = ?', [agentId]);
}

export async function deleteProduct(productId: string) {
  const product = await findProduct(productId);
  if (!product) return;
  await enqueueSyncChange({
    entityType: 'product',
    entityId: productId,
    businessId: product.userId || product.userid || '',
    operation: 'delete',
  });

  if (!isTauri) {
    const products = getLocalStorageItem<any>('upshop_products');
    setLocalStorageItem('upshop_products', products.filter(p => p.id !== productId));
    return;
  }
  const db = await getDb();
  await db.execute('DELETE FROM products WHERE id = ?', [productId]);
}

export async function saveNote(note: any) {
  if (!isTauri) {
    const notes = getLocalStorageItem<any>('upshop_notes');
    const idx = notes.findIndex(n => n.id === note.id);
    const item = {
      ...note,
      isPinned: note.isPinned ? 1 : 0,
      status: note.status || 'active'
    };
    if (idx > -1) {
      notes[idx] = item;
    } else {
      notes.unshift(item);
    }
    setLocalStorageItem('upshop_notes', notes);
    return;
  }
  const db = await getDb();
  const existing = await db.select<any[]>('SELECT id FROM notes WHERE id = ?', [note.id]);
  if (existing.length > 0) {
    await db.execute(
      `UPDATE notes SET title = ?, content = ?, tags = ?, category = ?, isPinned = ?, status = ?, dueDate = ?, timestamp = ? WHERE id = ?`,
      [note.title, note.content, note.tags || '', note.category || 'general', note.isPinned ? 1 : 0, note.status || 'active', note.dueDate || null, note.timestamp || new Date().toISOString(), note.id]
    );
  } else {
    await db.execute(
      `INSERT INTO notes (id, userId, title, content, tags, category, isPinned, status, dueDate, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [note.id, note.userId, note.title, note.content, note.tags || '', note.category || 'general', note.isPinned ? 1 : 0, note.status || 'active', note.dueDate || null, note.timestamp || new Date().toISOString()]
    );
  }
}

export async function getUserNotes(userId: string) {
  if (!isTauri) {
    const notes = getLocalStorageItem<any>('upshop_notes');
    return notes
      .filter(n => n.userId === userId)
      .map(n => ({ ...n, isPinned: !!n.isPinned }))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }
  const db = await getDb();
  const rows = await db.select<any[]>('SELECT * FROM notes WHERE userId = ? ORDER BY isPinned DESC, timestamp DESC', [userId]);
  return rows.map(n => ({ ...n, isPinned: !!n.isPinned }));
}

export async function deleteNote(noteId: string) {
  if (!isTauri) {
    const notes = getLocalStorageItem<any>('upshop_notes');
    setLocalStorageItem('upshop_notes', notes.filter(n => n.id !== noteId));
    return;
  }
  const db = await getDb();
  await db.execute('DELETE FROM notes WHERE id = ?', [noteId]);
}



