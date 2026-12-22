import {
  applyCloudBusinessRecords,
  applyCloudProducts,
  BusinessSyncRecord,
  findProduct,
  getBusinessRecordPayload,
  getPendingSyncChanges,
  PendingSyncChange,
  removeSyncChange,
  setSyncChangeError,
  updateProductImagePath,
} from './db-client';
import { supabase } from './supabase';

type LocalProduct = {
  id: string;
  userId?: string;
  name: string;
  category?: string;
  type?: string;
  price?: number;
  buyingPrice?: number;
  boxBuyingPrice?: number;
  boxSellingPrice?: number;
  piecesPerBox?: number;
  warehouseStock?: number;
  shopStock?: number;
  minStockLevel?: number;
  imageUrl?: string | null;
  imagePath?: string | null;
  expiryDate?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

const PRODUCT_PHOTO_BUCKET = 'product-photos';
const MAX_PRODUCT_PHOTO_BYTES = 5 * 1024 * 1024;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PHOTO_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

let syncInProgress: Promise<void> | null = null;

function emitSyncStatus(pending: number, error?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('upshop_sync_status', {
      detail: { pending, error: error ?? null },
    }),
  );
}

async function getPhotoBlob(dataUrl: string): Promise<Blob> {
  const response = await fetch(dataUrl);
  if (!response.ok) throw new Error('Could not read the locally saved product photo.');
  const photo = await response.blob();
  if (!PHOTO_EXTENSIONS[photo.type]) {
    throw new Error('Product photos must be JPEG, PNG, WebP, or AVIF.');
  }
  if (photo.size > MAX_PRODUCT_PHOTO_BYTES) {
    throw new Error('Product photos must be 5 MiB or smaller.');
  }
  return photo;
}

async function uploadProductPhoto(
  businessId: string,
  product: LocalProduct,
): Promise<string | null> {
  if (!product.imageUrl?.startsWith('data:image/')) return product.imagePath ?? null;

  const photo = await getPhotoBlob(product.imageUrl);
  const extension = PHOTO_EXTENSIONS[photo.type];
  const path = `${businessId}/${product.id}/main.${extension}`;
  const { error } = await supabase.storage
    .from(PRODUCT_PHOTO_BUCKET)
    .upload(path, photo, { contentType: photo.type, upsert: true });
  if (error) throw new Error(`Product photo upload failed: ${error.message}`);
  return path;
}

async function syncProduct(change: PendingSyncChange): Promise<void> {
  if (!UUID_PATTERN.test(change.businessId)) {
    throw new Error('This product is missing a valid business account ID for cloud sync.');
  }

  if (change.operation === 'delete') {
    const { data: remoteProduct, error: readError } = await supabase
      .from('products')
      .select('image_path')
      .eq('id', change.entityId)
      .eq('business_id', change.businessId)
      .maybeSingle();
    if (readError) throw new Error(`Could not check the cloud product before deletion: ${readError.message}`);

    if (remoteProduct?.image_path) {
      const { error: photoError } = await supabase.storage
        .from(PRODUCT_PHOTO_BUCKET)
        .remove([remoteProduct.image_path]);
      if (photoError) throw new Error(`Product photo deletion failed: ${photoError.message}`);
    }

    const { error } = await supabase
      .from('products')
      .delete()
      .eq('id', change.entityId)
      .eq('business_id', change.businessId);
    if (error) throw new Error(`Product deletion sync failed: ${error.message}`);
    return;
  }

  const product = (await findProduct(change.entityId)) as LocalProduct | null;
  if (!product) throw new Error('The locally saved product is missing; its cloud update was not sent.');

  const imagePath = await uploadProductPhoto(change.businessId, product);
  const { error } = await supabase.from('products').upsert(
    {
      id: product.id,
      business_id: change.businessId,
      name: product.name,
      category: product.category || 'General',
      type: product.type || 'Standard',
      price: product.price || 0,
      buying_price: product.buyingPrice || 0,
      box_buying_price: product.boxBuyingPrice || 0,
      box_selling_price: product.boxSellingPrice || 0,
      pieces_per_box: product.piecesPerBox || 1,
      warehouse_stock: product.warehouseStock || 0,
      shop_stock: product.shopStock || 0,
      min_stock_level: product.minStockLevel || 5,
      image_path: imagePath,
      expiry_date: product.expiryDate || null,
      created_at: product.createdAt || new Date().toISOString(),
      updated_at: product.updatedAt || new Date().toISOString(),
    },
    { onConflict: 'id' },
  );
  if (error) throw new Error(`Product sync failed: ${error.message}`);

  if (imagePath !== (product.imagePath ?? null)) {
    await updateProductImagePath(product.id, imagePath);
  }
}

async function syncBusinessRecord(change: PendingSyncChange): Promise<void> {
  if (!UUID_PATTERN.test(change.businessId)) {
    throw new Error('This record is missing a valid business account ID for cloud sync.');
  }
  if (change.entityType === 'product') return;

  const isDeleted = change.operation === 'delete';
  const payload = isDeleted
    ? {}
    : await getBusinessRecordPayload(change.entityType, change.entityId, change.businessId);
  if (!payload) throw new Error(`The locally saved ${change.entityType} could not be found.`);

  const { error } = await supabase.from('business_sync_records').upsert(
    {
      business_id: change.businessId,
      entity_type: change.entityType,
      entity_id: change.entityId,
      payload,
      updated_at: new Date().toISOString(),
      is_deleted: isDeleted,
    },
    { onConflict: 'business_id,entity_type,entity_id' },
  );
  if (error) throw new Error(`${change.entityType} sync failed: ${error.message}`);
}

async function pullCloudData(businessId: string): Promise<void> {
  const { data: products, error: productError } = await supabase
    .from('products')
    .select(
      'id, name, category, type, price, buying_price, warehouse_stock, shop_stock, min_stock_level, image_path, expiry_date, created_at, updated_at',
    )
    .eq('business_id', businessId)
    .order('updated_at', { ascending: true });
  if (productError) throw new Error(`Could not download the product catalogue: ${productError.message}`);

  const cloudProducts = products ?? [];
  const imagePaths = [...new Set(
    cloudProducts.map((product) => product.image_path).filter((path): path is string => Boolean(path)),
  )];
  const photoUrlByPath = new Map<string, string>();
  if (imagePaths.length > 0) {
    const { data: photos, error: photoError } = await supabase
      .storage
      .from(PRODUCT_PHOTO_BUCKET)
      .createSignedUrls(imagePaths, 60 * 60 * 24);
    if (photoError) throw new Error(`Could not create product photo links: ${photoError.message}`);
    for (const photo of photos ?? []) {
      if (photo.error) throw new Error(`Could not create a product photo link: ${photo.error}`);
      if (photo.path && photo.signedUrl) photoUrlByPath.set(photo.path, photo.signedUrl);
    }
  }
  await applyCloudProducts(
    cloudProducts.map((product) => ({
      ...product,
      image_url: product.image_path ? photoUrlByPath.get(product.image_path) ?? null : null,
    })),
    businessId,
  );

  const records: BusinessSyncRecord[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from('business_sync_records')
      .select('business_id, entity_type, entity_id, payload, updated_at, is_deleted')
      .eq('business_id', businessId)
      .order('updated_at', { ascending: true })
      .range(offset, offset + 999);
    if (error) throw new Error(`Could not download business records: ${error.message}`);
    records.push(
      ...((data ?? []).map((record) => ({
        businessId: record.business_id,
        entityType: record.entity_type,
        entityId: record.entity_id,
        payload: record.payload,
        updatedAt: record.updated_at,
        isDeleted: record.is_deleted,
      })) as BusinessSyncRecord[]),
    );
    if (!data || data.length < 1000) break;
  }
  await applyCloudBusinessRecords(records);
}

async function runSync(): Promise<void> {
  const changes = await getPendingSyncChanges();
  if (typeof window === 'undefined' || !navigator.onLine) {
    emitSyncStatus(changes.length);
    return;
  }

  const { data, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!data.session) {
    emitSyncStatus(changes.length);
    return;
  }

  let firstError: string | undefined;
  for (const change of changes) {
    try {
      if (change.entityType === 'product') await syncProduct(change);
      else await syncBusinessRecord(change);
      await removeSyncChange(change.id);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Could not sync this change.';
      await setSyncChangeError(change.id, message);
      firstError ??= message;
    }
  }

  const sessionUser = data.session.user;
  const appMetadata = sessionUser.app_metadata ?? {};
  const businessId = appMetadata.account_role === 'agent' && typeof appMetadata.admin_id === 'string'
    ? appMetadata.admin_id
    : sessionUser.id;
  if (!UUID_PATTERN.test(businessId)) {
    throw new Error('The signed-in account does not have a valid business ID for cloud sync.');
  }
  await pullCloudData(businessId);

  const pending = (await getPendingSyncChanges()).length;
  emitSyncStatus(pending, firstError);
  if (firstError) throw new Error(firstError);
}

export function syncPendingChanges(): Promise<void> {
  if (!syncInProgress) {
    syncInProgress = runSync().finally(() => {
      syncInProgress = null;
    });
  }
  return syncInProgress;
}

export async function getQueuedSyncCount(): Promise<number> {
  return (await getPendingSyncChanges()).length;
}
