"use client";

import Link from "next/link";
import { upload } from "@vercel/blob/client";
import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import type { CatalogProduct, OrderView } from "@/lib/types";

type VariantInput = { size: string; stock: string };
type PatternInput = {
  id?: string;
  name: string;
  imageUrls: string[];
  photos: File[];
  variants: VariantInput[];
};
type ProductForm = {
  name: string;
  description: string;
  category: string;
  price: string;
  patterns: PatternInput[];
  isActive: boolean;
  isSaleEnabled: boolean;
};
type PosLine = { variantId: string; quantity: number };
type PosReceipt = { orderNumber: string; total: number };

const blankProduct: ProductForm = {
  name: "",
  description: "",
  category: "",
  price: "",
  patterns: [{ name: "Estampado 1", imageUrls: [], photos: [], variants: [{ size: "", stock: "0" }] }],
  isActive: true,
  isSaleEnabled: true,
};

function formatPrice(price: number) {
  return new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(price);
}

function formatDate(value: string | Date) {
  return new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

async function responseError(response: Response) {
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "No se pudo completar la acción.");
  return result;
}

async function hasExpectedSignature(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (file.type === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (file.type === "image/png") return bytes.subarray(0, 8).join(",") === "137,80,78,71,13,10,26,10";
  if (file.type === "image/webp") {
    return bytes.length >= 12
      && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF"
      && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP";
  }
  return false;
}

function productToForm(product: CatalogProduct): ProductForm {
  return {
    name: product.name,
    description: product.description,
    category: product.category,
    price: String(product.price),
    patterns: product.patterns.map((pattern) => ({
      id: pattern.id,
      name: pattern.name,
      imageUrls: pattern.imageUrls,
      photos: [],
      variants: product.variants
        .filter((variant) => variant.patternId === pattern.id && (!product.isActive || variant.isActive))
        .map(({ size, stock }) => ({ size, stock: String(stock) })),
    })),
    isActive: product.isActive,
    isSaleEnabled: product.isSaleEnabled,
  };
}

export function AdminPanel({ initialProducts, initialOrders, email }: {
  initialProducts: CatalogProduct[];
  initialOrders: OrderView[];
  email: string;
}) {
  const [products, setProducts] = useState(initialProducts);
  const [orders, setOrders] = useState(initialOrders);
  const [activeTab, setActiveTab] = useState<"products" | "orders" | "pos">("products");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ProductForm>(blankProduct);
  const [posProductId, setPosProductId] = useState("");
  const [posPatternId, setPosPatternId] = useState("");
  const [posVariantId, setPosVariantId] = useState("");
  const [posQuantity, setPosQuantity] = useState("1");
  const [posCart, setPosCart] = useState<PosLine[]>([]);
  const [posReceipt, setPosReceipt] = useState<PosReceipt | null>(null);
  const [photoPreviews, setPhotoPreviews] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const posProducts = products.filter((product) => product.isActive);
  const selectedPosProduct = posProducts.find((product) => product.id === posProductId);
  const posPatterns = selectedPosProduct?.patterns.filter((pattern) => pattern.isActive) ?? [];
  const selectedPosPattern = posPatterns.find((pattern) => pattern.id === posPatternId);
  const posVariants = selectedPosProduct?.variants.filter(
    (variant) => variant.patternId === posPatternId && variant.isActive && variant.stock > 0,
  ) ?? [];
  const selectedPosVariant = posVariants.find((variant) => variant.id === posVariantId);
  const posCartDetails = posCart.flatMap((line) => {
    const product = products.find((item) => item.isActive && item.variants.some((variant) => variant.id === line.variantId));
    const variant = product?.variants.find((item) => item.id === line.variantId);
    return product && variant
      ? [{ ...line, product, variant }]
      : [];
  });
  const posTotal = posCartDetails.reduce((total, line) => total + line.product.price * line.quantity, 0);

  useEffect(() => {
    const previews = Object.fromEntries(form.patterns.map((pattern) => [
      pattern.id ?? pattern.name,
      pattern.photos.map((photo) => URL.createObjectURL(photo)),
    ]));
    setPhotoPreviews(previews);
    return () => Object.values(previews).flat().forEach((previewUrl) => URL.revokeObjectURL(previewUrl));
  }, [form.patterns]);

  function resetForm() {
    setEditingId(null);
    setForm(blankProduct);
  }

  function editProduct(product: CatalogProduct) {
    setEditingId(product.id);
    setForm(productToForm(product));
    setError("");
    setNotice("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function updateVariant(patternIndex: number, variantIndex: number, field: keyof VariantInput, value: string) {
    setForm((current) => ({
      ...current,
      patterns: current.patterns.map((pattern, index) => index !== patternIndex ? pattern : ({
        ...pattern,
        variants: pattern.variants.map((variant, itemIndex) =>
          itemIndex === variantIndex ? { ...variant, [field]: value } : variant,
        ),
      })),
    }));
  }

  function selectPhoto(patternIndex: number, event: ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(event.target.files ?? []);
    event.target.value = "";
    setError("");
    setNotice("");
    if (selectedFiles.some((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type))) {
      setError("Usá una imagen JPG, PNG o WebP.");
      return;
    }
    if (selectedFiles.some((file) => file.size === 0 || file.size > 5 * 1024 * 1024)) {
      setError("La imagen debe pesar menos de 5 MB.");
      return;
    }
    const pattern = form.patterns[patternIndex];
    if (pattern.imageUrls.length + pattern.photos.length + selectedFiles.length > 10) {
      setError("Podés cargar hasta 10 fotos por estampado.");
      return;
    }
    setForm((current) => ({
      ...current,
      patterns: current.patterns.map((item, index) => index === patternIndex
        ? { ...item, photos: [...item.photos, ...selectedFiles] }
        : item),
    }));
  }

  async function submitProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (form.patterns.some((pattern) => pattern.imageUrls.length + pattern.photos.length === 0)) {
        throw new Error("Cada estampado debe tener al menos una foto.");
      }

      const newPhotos = form.patterns.flatMap((pattern) => pattern.photos);
      if (!(await Promise.all(newPhotos.map(hasExpectedSignature))).every(Boolean)) {
        throw new Error("El archivo no coincide con el formato de imagen seleccionado.");
      }
      const patterns = await Promise.all(form.patterns.map(async (pattern) => {
        const uploadedImageUrls = await Promise.all(pattern.photos.map(async (photo) => {
          const extension = photo.type === "image/jpeg" ? "jpg" : photo.type.split("/")[1];
          const blob = await upload(`products/${crypto.randomUUID()}.${extension}`, photo, {
            access: "public",
            handleUploadUrl: "/api/admin/upload",
            contentType: photo.type,
          });
          return blob.url;
        }));
        return {
          id: pattern.id,
          name: pattern.name,
          imageUrls: [...pattern.imageUrls, ...uploadedImageUrls],
          variants: pattern.variants.map((variant) => ({ size: variant.size, stock: Number(variant.stock) })),
        };
      }));

      const payload = {
        ...form,
        patterns,
        price: Number(form.price),
      };
      const endpoint = editingId ? `/api/admin/products/${editingId}` : "/api/admin/products";
      const result = await responseError(await fetch(endpoint, {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }));

      const response = await fetch("/api/admin/products", { cache: "no-store" });
      const refreshedProducts = await responseError(response) as CatalogProduct[];
      setProducts(refreshedProducts);
      resetForm();
      setNotice(result.warning ?? (editingId ? "Producto actualizado." : "Producto creado."));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo guardar el producto.");
    } finally {
      setBusy(false);
    }
  }

  async function archiveProduct(product: CatalogProduct) {
    if (!window.confirm(`¿Querés ${product.isActive ? "archivar" : "volver a publicar"} ${product.name}?`)) return;
    setError("");
    setNotice("");
    try {
      if (product.isActive) {
        await responseError(await fetch(`/api/admin/products/${product.id}`, { method: "DELETE" }));
      } else {
        await responseError(await fetch(`/api/admin/products/${product.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: product.name,
            description: product.description,
            category: product.category,
            price: product.price,
            isActive: true,
            isSaleEnabled: product.isSaleEnabled,
            patterns: product.patterns.map((pattern) => ({
              id: pattern.id,
              name: pattern.name,
              imageUrls: pattern.imageUrls,
              variants: product.variants
                .filter((variant) => variant.patternId === pattern.id)
                .map(({ size, stock }) => ({ size, stock })),
            })),
          }),
        }));
      }
      const refreshed = await responseError(await fetch("/api/admin/products", { cache: "no-store" })) as CatalogProduct[];
      setProducts(refreshed);
      setNotice(product.isActive ? "Producto archivado; no aparecerá en la tienda." : "Producto publicado.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo cambiar el estado del producto.");
    }
  }

  async function toggleProductSale(product: CatalogProduct) {
    const isSaleEnabled = !product.isSaleEnabled;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await responseError(await fetch(`/api/admin/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isSaleEnabled }),
      }));
      const refreshed = await responseError(await fetch("/api/admin/products", { cache: "no-store" })) as CatalogProduct[];
      setProducts(refreshed);
      setNotice(isSaleEnabled
        ? "Venta online habilitada."
        : "Venta online pausada; el producto sigue visible y disponible en el punto de venta.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo cambiar el estado de venta.");
    } finally {
      setBusy(false);
    }
  }

  async function updateOrder(order: OrderView, status: "confirmed" | "shipped" | "cancelled") {
    const prompt = status === "cancelled"
      ? `¿${order.channel === "pos" ? "Anular la venta" : "Cancelar el pedido"} y devolver las unidades al stock?`
      : `¿Cambiar el estado del pedido a "${status === "confirmed" ? "confirmado" : "enviado"}"?`;
    if (!window.confirm(prompt)) return;
    setError("");
    setNotice("");
    try {
      await responseError(await fetch("/api/admin/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: order.id, status }),
      }));
      const refreshed = await responseError(await fetch("/api/admin/orders", { cache: "no-store" })) as OrderView[];
      setOrders(refreshed);
      setNotice(`Pedido ${order.orderNumber} actualizado.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo actualizar el pedido.");
    }
  }

  function addPosLine() {
    if (!selectedPosProduct || !selectedPosVariant) {
      setError("Seleccioná un producto, estampado y talle con stock.");
      return;
    }
    const quantity = Number(posQuantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      setError("Ingresá una cantidad válida.");
      return;
    }
    const currentQuantity = posCart.find((line) => line.variantId === selectedPosVariant.id)?.quantity ?? 0;
    if (currentQuantity + quantity > selectedPosVariant.stock) {
      setError(`Solo hay ${selectedPosVariant.stock} unidades disponibles de ese talle.`);
      return;
    }

    setPosCart((current) => {
      const existing = current.find((line) => line.variantId === selectedPosVariant.id);
      return existing
        ? current.map((line) => line.variantId === selectedPosVariant.id
          ? { ...line, quantity: line.quantity + quantity }
          : line)
        : [...current, { variantId: selectedPosVariant.id, quantity }];
    });
    setPosReceipt(null);
    setPosQuantity("1");
    setError("");
    setNotice("");
  }

  function adjustPosQuantity(variantId: string, delta: number) {
    const detail = posCartDetails.find((line) => line.variantId === variantId);
    if (!detail) return;
    setPosCart((current) => current.map((line) => {
      if (line.variantId !== variantId) return line;
      return { ...line, quantity: Math.min(detail.variant.stock, Math.max(1, line.quantity + delta)) };
    }));
    setPosReceipt(null);
  }

  function removePosLine(variantId: string) {
    setPosCart((current) => current.filter((line) => line.variantId !== variantId));
    setPosReceipt(null);
  }

  async function finalizePosSale() {
    if (posCart.length === 0) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await responseError(await fetch("/api/admin/pos-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: posCartDetails.map(({ variantId, quantity, product }) => ({
            variantId,
            quantity,
            expectedUnitPrice: product.price,
          })),
        }),
      })) as PosReceipt;
      setPosCart([]);
      setPosReceipt(result);
      setNotice(`Venta ${result.orderNumber} confirmada.`);

      try {
        const [refreshedProducts, refreshedOrders] = await Promise.all([
          fetch("/api/admin/products", { cache: "no-store" }).then(responseError) as Promise<CatalogProduct[]>,
          fetch("/api/admin/orders", { cache: "no-store" }).then(responseError) as Promise<OrderView[]>,
        ]);
        setProducts(refreshedProducts);
        setOrders(refreshedOrders);
      } catch {
        setError(`La venta ${result.orderNumber} se registró, pero no se pudo actualizar la vista. Recargá el panel.`);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo finalizar la venta.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" });
    window.location.assign("/admin/login");
  }

  return (
    <main className="admin-page">
      <header className="admin-header">
        <Link className="brand" href="/">
          <img src="/images/logo-pachus.jpeg" alt="" className="brand__logo" />
          <span className="brand__wordmark">Pachus<span>administración</span></span>
        </Link>
        <div className="admin-header__account"><span>{email}</span><button type="button" className="button button--outline" onClick={logout}>Cerrar sesión</button></div>
      </header>

      <section className="admin-content">
        <div className="admin-title">
          <div><div className="eyebrow"><span></span> Tu espacio Pachus</div><h1>Panel de administración</h1><p>Administrá productos, stock, pedidos y ventas de mostrador.</p></div>
          <Link className="text-link" href="/">Volver a la tienda <span aria-hidden="true">↗</span></Link>
        </div>
        <div className="admin-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={activeTab === "products"} className={activeTab === "products" ? "is-active" : ""} onClick={() => setActiveTab("products")}>Productos <span>{products.filter((product) => product.isActive).length}</span></button>
          <button type="button" role="tab" aria-selected={activeTab === "orders"} className={activeTab === "orders" ? "is-active" : ""} onClick={() => setActiveTab("orders")}>Pedidos <span>{orders.filter((order) => order.status === "pending").length} pendientes</span></button>
          <button type="button" role="tab" aria-selected={activeTab === "pos"} className={activeTab === "pos" ? "is-active" : ""} onClick={() => setActiveTab("pos")}>Punto de venta</button>
        </div>
        {(error || notice) && <div className={`admin-notice${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || notice}</div>}

        {activeTab === "products" ? (
          <div className="admin-product-layout">
            <section className="admin-card admin-product-form">
              <div className="admin-card-heading"><div><span className="eyebrow"><span></span> Catálogo</span><h2>{editingId ? "Editar producto" : "Nuevo producto"}</h2></div>{editingId && <button className="text-link" type="button" onClick={resetForm}>Cancelar edición</button>}</div>
              <form onSubmit={submitProduct}>
                <label>Nombre del producto<input required minLength={2} maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
                <label>Descripción<textarea required minLength={5} maxLength={2000} rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
                <div className="admin-form-row">
                  <label>Categoría<input required minLength={2} maxLength={60} placeholder="Abrigos, Enteritos…" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} /></label>
                  <label>Precio (ARS)<input required type="number" min="1" step="1" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} /></label>
                </div>
                <div className="admin-pattern-list">
                  {form.patterns.map((pattern, patternIndex) => {
                    const patternKey = pattern.id ?? pattern.name;
                    const previews = photoPreviews[patternKey] ?? [];
                    const photoCount = pattern.imageUrls.length + pattern.photos.length;
                    return (
                      <fieldset className="admin-pattern" key={pattern.id ?? `new-${patternIndex}`}>
                        <legend>Estampado {patternIndex + 1}</legend>
                        <div className="admin-pattern-heading">
                          <label>Nombre del estampado<input required maxLength={60} placeholder="Flores, rayas…" value={pattern.name} onChange={(event) => setForm((current) => ({
                            ...current,
                            patterns: current.patterns.map((item, index) => index === patternIndex ? { ...item, name: event.target.value } : item),
                          }))} /></label>
                          <button className="variant-remove" type="button" aria-label={`Quitar estampado ${patternIndex + 1}`} disabled={form.patterns.length === 1} onClick={() => setForm((current) => ({
                            ...current,
                            patterns: current.patterns.filter((_, index) => index !== patternIndex),
                          }))}>−</button>
                        </div>
                        <div className="admin-photo-field">
                          <span className="admin-photo-title">Fotos ({photoCount}/10)</span>
                          <div className="admin-image-list">
                            {pattern.imageUrls.map((imageUrl, imageIndex) => (
                              <div className="admin-image-item" key={imageUrl}>
                                <img src={imageUrl} alt={`Foto ${imageIndex + 1} de ${pattern.name}`} />
                                <button type="button" aria-label={`Quitar foto ${imageIndex + 1} de ${pattern.name}`} onClick={() => setForm((current) => ({
                                  ...current,
                                  patterns: current.patterns.map((item, index) => index === patternIndex
                                    ? { ...item, imageUrls: item.imageUrls.filter((_, index) => index !== imageIndex) }
                                    : item),
                                }))}>×</button>
                              </div>
                            ))}
                            {previews.map((previewUrl, photoIndex) => (
                              <div className="admin-image-item" key={`${previewUrl}-${photoIndex}`}>
                                <img src={previewUrl} alt={`Foto nueva ${photoIndex + 1} de ${pattern.name}`} />
                                <button type="button" aria-label={`Quitar foto nueva ${photoIndex + 1} de ${pattern.name}`} onClick={() => setForm((current) => ({
                                  ...current,
                                  patterns: current.patterns.map((item, index) => index === patternIndex
                                    ? { ...item, photos: item.photos.filter((_, index) => index !== photoIndex) }
                                    : item),
                                }))}>×</button>
                              </div>
                            ))}
                            {photoCount < 10 && (
                              <div className="admin-photo-details">
                                <input className="sr-only" id={`product-photo-${patternIndex}`} type="file" multiple accept="image/jpeg,image/png,image/webp" aria-describedby={`product-photo-help-${patternIndex}`} onChange={(event) => selectPhoto(patternIndex, event)} />
                                <label className="admin-photo-button button button--outline" htmlFor={`product-photo-${patternIndex}`}>+ Agregar fotos</label>
                              </div>
                            )}
                          </div>
                          <small className="field-note" id={`product-photo-help-${patternIndex}`}>JPG, PNG o WebP · máximo 5 MB por foto · hasta 10 por estampado.</small>
                        </div>
                        <fieldset className="variant-editor">
                          <legend>Talles y stock de {pattern.name || "este estampado"}</legend>
                          {pattern.variants.map((variant, variantIndex) => (
                            <div className="admin-form-row variant-row" key={variantIndex}>
                              <label>Talle<input required maxLength={24} placeholder="S, M, L…" value={variant.size} onChange={(event) => updateVariant(patternIndex, variantIndex, "size", event.target.value)} /></label>
                              <label>Cantidad<input required type="number" min="0" max="100000" step="1" value={variant.stock} onChange={(event) => updateVariant(patternIndex, variantIndex, "stock", event.target.value)} /></label>
                              <button className="variant-remove" type="button" aria-label={`Quitar talle ${variant.size || variantIndex + 1}`} disabled={pattern.variants.length === 1} onClick={() => setForm((current) => ({
                                ...current,
                                patterns: current.patterns.map((item, index) => index === patternIndex
                                  ? { ...item, variants: item.variants.filter((_, index) => index !== variantIndex) }
                                  : item),
                              }))}>−</button>
                            </div>
                          ))}
                          <button className="variant-add" type="button" disabled={pattern.variants.length >= 30} onClick={() => setForm((current) => ({
                            ...current,
                            patterns: current.patterns.map((item, index) => index === patternIndex
                              ? { ...item, variants: [...item.variants, { size: "", stock: "0" }] }
                              : item),
                          }))}>+ Agregar talle</button>
                        </fieldset>
                      </fieldset>
                    );
                  })}
                  <button className="variant-add" type="button" disabled={form.patterns.length >= 20} onClick={() => setForm((current) => ({
                    ...current,
                    patterns: [...current.patterns, {
                      name: `Estampado ${current.patterns.length + 1}`,
                      imageUrls: [],
                      photos: [],
                      variants: [{ size: "", stock: "0" }],
                    }],
                  }))}>+ Agregar estampado</button>
                </div>
                <label className="checkbox-label"><input type="checkbox" checked={form.isActive} onChange={(event) => setForm({ ...form, isActive: event.target.checked })} /> Mostrar en la tienda</label>
                <label className="checkbox-label"><input type="checkbox" checked={form.isSaleEnabled} onChange={(event) => setForm({ ...form, isSaleEnabled: event.target.checked })} /> Habilitar venta en tienda online</label>
                <small className="field-note">Si la deshabilitás, seguirá visible pero no se podrá pedir online. El punto de venta no cambia.</small>
                <button className="button button--primary admin-save" type="submit" disabled={busy}>{busy ? "Guardando…" : editingId ? "Guardar cambios" : "Crear producto"}</button>
              </form>
            </section>

            <section className="admin-product-list">
              <div className="admin-card-heading"><div><span className="eyebrow"><span></span> Inventario</span><h2>Productos ({products.length})</h2></div></div>
              {products.length ? products.map((product) => (
                <article className={`admin-product-row${product.isActive ? "" : " is-archived"}`} key={product.id}>
                  <img src={product.imageUrl} alt="" />
                  <div className="admin-product-row__main"><span className="admin-product-row__category">{product.category}{!product.isActive && " · Archivado"}{product.isActive && !product.isSaleEnabled && " · Venta pausada"}</span><h3>{product.name}</h3><span>{formatPrice(product.price)} · {product.patterns.length} estampados</span><span>{product.patterns.map((pattern) => `${pattern.name}: ${product.variants.filter((variant) => variant.patternId === pattern.id && variant.isActive).map((variant) => `${variant.size} (${variant.stock})`).join(", ") || "sin talles activos"}`).join(" · ")}</span></div>
                  <div className="admin-row-actions"><button type="button" onClick={() => editProduct(product)}>Editar</button><button type="button" disabled={busy} onClick={() => toggleProductSale(product)}>{product.isSaleEnabled ? "Pausar venta" : "Habilitar venta"}</button><button type="button" onClick={() => archiveProduct(product)}>{product.isActive ? "Archivar" : "Publicar"}</button></div>
                </article>
              )) : <div className="admin-empty">Todavía no hay productos. Completá el formulario para crear el primero.</div>}
            </section>
          </div>
        ) : activeTab === "orders" ? (
          <section className="admin-orders">
            {orders.length ? orders.map((order) => (
              <article className="admin-order-card" key={order.id}>
                <header className="admin-order-heading"><div><span className="order-number">{order.orderNumber}</span><span className={`order-status order-status--${order.status}`}>{order.status === "pending" ? "Pendiente" : order.status === "confirmed" ? "Confirmado" : order.status === "shipped" ? "Enviado" : "Cancelado"}</span><span className="order-channel">{order.channel === "pos" ? "Mostrador" : "Tienda online"}</span></div><time>{formatDate(order.createdAt)}</time></header>
                <div className="admin-order-content">
                  <div className="admin-order-customer">
                    <h3>{order.channel === "pos" ? "Venta de mostrador" : order.customerName}</h3>
                    {order.customerEmail && <a href={`mailto:${order.customerEmail}`}>{order.customerEmail}</a>}
                    {order.customerPhone && <a href={`tel:${order.customerPhone}`}>{order.customerPhone}</a>}
                    {order.customerAddress && <span>{order.customerAddress}</span>}
                    {order.notes && <p>Nota: {order.notes}</p>}
                  </div>
                  <div className="admin-order-lines">{order.items.map((item) => <div key={item.id}><span>{item.quantity} × {item.productName} · {item.patternName} · talle {item.size}</span><strong>{formatPrice(item.unitPrice * item.quantity)}</strong></div>)}<div className="admin-order-total"><span>Total</span><strong>{formatPrice(order.total)}</strong></div></div>
                </div>
                <footer className="admin-order-actions">
                  {order.status === "pending" && <><button type="button" className="button button--primary" onClick={() => updateOrder(order, "confirmed")}>Confirmar pedido</button><button type="button" className="button button--outline" onClick={() => updateOrder(order, "cancelled")}>Cancelar y devolver stock</button></>}
                  {order.status === "confirmed" && order.channel === "online" && <><button type="button" className="button button--primary" onClick={() => updateOrder(order, "shipped")}>Marcar enviado</button><button type="button" className="button button--outline" onClick={() => updateOrder(order, "cancelled")}>Cancelar y devolver stock</button></>}
                  {order.status === "confirmed" && order.channel === "pos" && <button type="button" className="button button--outline" onClick={() => updateOrder(order, "cancelled")}>Anular venta y devolver stock</button>}
                  {order.status === "shipped" && <span>Pedido completado</span>}
                  {order.status === "cancelled" && <span>{order.channel === "pos" ? "Venta anulada" : "Pedido cancelado"} · stock devuelto</span>}
                </footer>
              </article>
            )) : <div className="admin-empty">Todavía no hay pedidos ni ventas. Aparecerán acá cuando registres una operación.</div>}
          </section>
        ) : (
          <div className="pos-layout">
            <section className="admin-card">
              <div className="admin-card-heading"><div><span className="eyebrow"><span></span> Venta presencial</span><h2>Agregar productos</h2></div></div>
              <label>Producto
                <select value={posProductId} onChange={(event) => {
                  setPosProductId(event.target.value);
                  setPosPatternId("");
                  setPosVariantId("");
                  setError("");
                }}>
                  <option value="">Seleccioná un producto</option>
                  {posProducts.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
                </select>
              </label>
              <label>Estampado
                <select value={posPatternId} disabled={!selectedPosProduct} onChange={(event) => {
                  setPosPatternId(event.target.value);
                  setPosVariantId("");
                  setError("");
                }}>
                  <option value="">Seleccioná un estampado</option>
                  {posPatterns.map((pattern) => <option key={pattern.id} value={pattern.id}>{pattern.name}</option>)}
                </select>
              </label>
              <label>Talle
                <select value={posVariantId} disabled={!selectedPosPattern} onChange={(event) => {
                  setPosVariantId(event.target.value);
                  setError("");
                }}>
                  <option value="">Seleccioná un talle disponible</option>
                  {posVariants.map((variant) => <option key={variant.id} value={variant.id}>{variant.size} · {variant.stock} disponibles</option>)}
                </select>
              </label>
              {selectedPosProduct && <p className="pos-unit-price">Precio unitario: {formatPrice(selectedPosProduct.price)}</p>}
              <div className="pos-add-row">
                <label>Cantidad
                  <input type="number" min="1" max={selectedPosVariant?.stock ?? 1} step="1" value={posQuantity} onChange={(event) => setPosQuantity(event.target.value)} />
                </label>
                <button className="button button--primary" type="button" onClick={addPosLine} disabled={!selectedPosVariant || busy}>Agregar al pedido</button>
              </div>
              {selectedPosProduct && !posPatterns.length && <p className="field-note">Este producto no tiene estampados activos.</p>}
              {selectedPosPattern && !posVariants.length && <p className="field-note">Este estampado no tiene talles con stock.</p>}
            </section>

            <section className="admin-card pos-ticket">
              <div className="admin-card-heading"><div><span className="eyebrow"><span></span> Resumen</span><h2>Detalle de la venta</h2></div></div>
              {posCartDetails.length ? (
                <div className="pos-cart">
                  {posCartDetails.map(({ variantId, quantity, product, variant }) => (
                    <div className="pos-cart-line" key={variantId}>
                      <div className="pos-cart-line__detail">
                        <strong>{product.name}</strong>
                        <span>{variant.patternName} · talle {variant.size}</span>
                        <span>{formatPrice(product.price)} c/u</span>
                      </div>
                      <div className="pos-cart-line__actions">
                        <button type="button" aria-label={`Quitar una unidad de ${product.name}`} disabled={quantity <= 1} onClick={() => adjustPosQuantity(variantId, -1)}>−</button>
                        <span>{quantity}</span>
                        <button type="button" aria-label={`Agregar una unidad de ${product.name}`} disabled={quantity >= variant.stock} onClick={() => adjustPosQuantity(variantId, 1)}>+</button>
                        <strong>{formatPrice(product.price * quantity)}</strong>
                        <button type="button" aria-label={`Quitar ${product.name} del pedido`} onClick={() => removePosLine(variantId)}>×</button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : <div className="admin-empty">Agregá un producto, estampado y talle para comenzar.</div>}
              <div className="pos-total"><span>Total a pagar</span><strong>{formatPrice(posTotal)}</strong></div>
              <button className="button button--primary pos-checkout" type="button" disabled={!posCartDetails.length || busy} onClick={finalizePosSale}>{busy ? "Finalizando…" : "Finalizar venta"}</button>
              {posReceipt && <div className="pos-receipt" role="status"><strong>Venta {posReceipt.orderNumber} confirmada</strong><span>Total registrado: {formatPrice(posReceipt.total)}</span></div>}
            </section>
          </div>
        )}
      </section>
    </main>
  );
}
