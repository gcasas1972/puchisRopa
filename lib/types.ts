export type CatalogVariant = {
  id: string;
  patternId: string;
  patternName: string;
  size: string;
  stock: number;
  isActive: boolean;
};

export type CatalogPattern = {
  id: string;
  name: string;
  imageUrls: string[];
  isActive: boolean;
};

export type CatalogProduct = {
  id: string;
  name: string;
  description: string;
  category: string;
  price: number;
  imageUrl: string;
  imageUrls: string[];
  patterns: CatalogPattern[];
  isActive: boolean;
  isSaleEnabled: boolean;
  variants: CatalogVariant[];
};

export type OrderItemView = {
  id: string;
  orderId: string;
  variantId: string;
  productName: string;
  patternName: string;
  size: string;
  unitPrice: number;
  quantity: number;
};

export type OrderView = {
  id: string;
  orderNumber: string;
  status: string;
  channel: "online" | "pos";
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  customerAddress: string | null;
  notes: string;
  total: number;
  createdAt: string | Date;
  items: OrderItemView[];
};
