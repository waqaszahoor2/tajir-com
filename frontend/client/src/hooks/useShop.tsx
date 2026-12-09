// Shop state — the demo-data store plus the live-API refresh path.
//
// Initial state is the HTML's seed() demo data (src/data/demo.ts), clearly
// labelled DEMO. When the backend is reachable, refreshFromApi() pulls the
// real catalog / inventory / customers / sales and replaces the demo lists;
// when it is not reachable the app keeps working on demo data (demo preview
// or unauthenticated data fallback — the data is not a login).
//
// Mapping notes (API_INVENTORY.md):
//  - API products have ONE stock figure (inventory balances); the demo model
//    splits qty (main branch) / back (reserve). Live data maps the balance
//    quantity -> qty and 0 -> back (the backend has no warehouses).
//  - API products have selling_price / cost_price / tax_rate / minimum_stock;
//    the demo model's `trade` (wholesale) has no backend field — live data
//    maps trade = selling_price until a wholesale price exists server-side.
//  - API sales have NO line items / customer / payment method — the demo Sale
//    shape keeps those fields for the demo ledger only. Live sales refresh
//    fills totals and created_at; items/payment stay empty.
//  - There is NO suppliers / purchase-orders endpoint: orders stay demo-only
//    (see the comment in services/api.ts).

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { seedDemoShop } from '../data/demo';
import type {
  Contact,
  DiscountMode,
  PriceTier,
  Product,
  Sale,
  ShopState,
  Warehouse,
} from '../types';
import { catalogApi, customersApi, inventoryApi, posApi, toNum } from '../services/api';
import { round } from '../utils/format';

export type CartLine = { id: number; qty: number };

export interface CartTotals {
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
}

export interface ShopContextValue extends ShopState {
  /** True when the lists below came from the live API (not demo data). */
  live: boolean;
  /** True while a refresh is in flight. */
  refreshing: boolean;
  refreshFromApi: () => Promise<boolean>;
  setShop: (patch: Partial<ShopState>) => void;

  // --- derived helpers (mirror the HTML's helpers) ---
  productById: (id: number) => Product | undefined;
  contactById: (id: number) => Contact | undefined;
  lowStock: () => Product[];
  skuQty: (p: Product, w?: Warehouse) => number;
  stockStatus: (p: Product, w?: Warehouse) => 'In stock' | 'Low stock' | 'Out of stock';

  // --- cart (mirror getCart() / editCart() / clearCart()) ---
  cartLines: { product: Product; qty: number; price: number; lineTotal: number }[];
  cartTotals: CartTotals;
  addToCart: (productId: number) => void;
  changeCartQty: (productId: number, delta: number) => void;
  removeFromCart: (productId: number) => void;
  clearCart: () => void;
  setCartCustomer: (contactId: number) => void;
  setCartDiscount: (value: number, mode: DiscountMode) => void;
  setPriceTier: (tier: PriceTier) => void;
  holdCart: () => void;
  resumeHeldCart: (index: number) => void;

  // --- filters / pagination (mirror the HTML's state fields) ---
  query: string;
  setQuery: (q: string) => void;
  category: string;
  setCategory: (c: string) => void;
  filter: string;
  setFilter: (f: string) => void;
  offset: number;
  setOffset: (n: number) => void;
  resetPaging: () => void;
  pageOf: <T>(rows: T[], size: number) => T[];
}

const ShopContext = createContext<ShopContextValue | null>(null);

export function ShopProvider({ children }: { children: ReactNode }) {
  const [shop, setShopState] = useState<ShopState>(() => seedDemoShop());
  const [live, setLive] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQueryState] = useState('');
  const [category, setCategoryState] = useState('All');
  const [filter, setFilterState] = useState('All');
  const [offset, setOffsetState] = useState(0);

  const setShop = useCallback((patch: Partial<ShopState>) => {
    setShopState((prev) => ({ ...prev, ...patch }));
  }, []);

  const setQuery = useCallback((q: string) => {
    setQueryState(q);
    setOffsetState(0);
  }, []);
  const setCategory = useCallback((c: string) => {
    setCategoryState(c);
    setOffsetState(0);
  }, []);
  const setFilter = useCallback((f: string) => {
    setFilterState(f);
    setOffsetState(0);
  }, []);
  const setOffset = useCallback((n: number) => setOffsetState(Math.max(0, n)), []);
  const resetPaging = useCallback(() => setOffsetState(0), []);
  const pageOf = useCallback(<T,>(rows: T[], size: number): T[] => {
    return rows.slice(offset, offset + size);
  }, [offset]);

  const productById = useCallback(
    (id: number) => shop.products.find((p) => p.id === id),
    [shop.products],
  );
  const contactById = useCallback(
    (id: number) => shop.contacts.find((c) => c.id === id),
    [shop.contacts],
  );
  const skuQty = useCallback(
    (p: Product, w: Warehouse = 'qty') => (w === 'all' ? p.qty + p.back : p[w]),
    [],
  );
  const stockStatus = useCallback(
    (p: Product, w: Warehouse = 'qty') => {
      const q = skuQty(p, w);
      return q === 0 ? 'Out of stock' : q <= p.min ? 'Low stock' : 'In stock';
    },
    [skuQty],
  );
  const lowStock = useCallback(
    () => shop.products.filter((p) => p.qty <= p.min),
    [shop.products],
  );

  // --- cart ---
  const priceOf = useCallback(
    (p: Product) => (shop.priceTier === 'trade' ? p.trade : p.price),
    [shop.priceTier],
  );
  const cartLines = useMemo(
    () =>
      shop.cart
        .map((line) => {
          const product = shop.products.find((p) => p.id === line.id);
          if (!product) return null;
          const price = priceOf(product);
          return { product, qty: line.qty, price, lineTotal: round(price * line.qty) };
        })
        .filter((l): l is NonNullable<typeof l> => l !== null),
    [shop.cart, shop.products, priceOf],
  );
  const cartTotals = useMemo<CartTotals>(() => {
    const subtotal = round(cartLines.reduce((a, l) => a + l.lineTotal, 0));
    const discount =
      shop.discountMode === '%'
        ? round(Math.min(subtotal, (subtotal * shop.discount) / 100))
        : round(Math.min(subtotal, shop.discount));
    const tax = round(((subtotal - discount) * shop.store.tax) / 100);
    return { subtotal, discount, tax, total: round(subtotal - discount + tax) };
  }, [cartLines, shop.discount, shop.discountMode, shop.store.tax]);

  const addToCart = useCallback((productId: number) => {
    setShopState((prev) => {
      const p = prev.products.find((x) => x.id === productId);
      if (!p) return prev;
      const line = prev.cart.find((l) => l.id === productId);
      const inCart = line ? line.qty : 0;
      if (inCart >= p.qty) return prev; // stock cap, like editCart()
      const cart = line
        ? prev.cart.map((l) => (l.id === productId ? { ...l, qty: l.qty + 1 } : l))
        : [...prev.cart, { id: productId, qty: 1 }];
      return { ...prev, cart };
    });
  }, []);
  const changeCartQty = useCallback((productId: number, delta: number) => {
    setShopState((prev) => {
      const p = prev.products.find((x) => x.id === productId);
      const line = prev.cart.find((l) => l.id === productId);
      if (!p || !line) return prev;
      const next = line.qty + delta;
      if (next <= 0) return { ...prev, cart: prev.cart.filter((l) => l.id !== productId) };
      if (next > p.qty) return prev; // stock cap
      return { ...prev, cart: prev.cart.map((l) => (l.id === productId ? { ...l, qty: next } : l)) };
    });
  }, []);
  const removeFromCart = useCallback((productId: number) => {
    setShopState((prev) => ({ ...prev, cart: prev.cart.filter((l) => l.id !== productId) }));
  }, []);
  const clearCart = useCallback(() => {
    setShopState((prev) => ({
      ...prev,
      cart: [],
      discount: 0,
      discountMode: '%',
      customer: 0,
    }));
  }, []);
  const setCartCustomer = useCallback((contactId: number) => {
    setShopState((prev) => ({ ...prev, customer: contactId }));
  }, []);
  const setCartDiscount = useCallback((value: number, mode: DiscountMode) => {
    setShopState((prev) => ({ ...prev, discount: value, discountMode: mode }));
  }, []);
  const setPriceTier = useCallback((tier: PriceTier) => {
    setShopState((prev) => ({ ...prev, priceTier: tier }));
  }, []);
  const holdCart = useCallback(() => {
    setShopState((prev) => {
      if (prev.cart.length === 0) return prev;
      const held = [
        ...prev.held,
        {
          cart: prev.cart,
          discount: prev.discount,
          discountMode: prev.discountMode,
          customer: prev.customer,
          priceTier: prev.priceTier,
        },
      ];
      return { ...prev, held, cart: [], discount: 0, discountMode: '%', customer: 0 };
    });
  }, []);
  const resumeHeldCart = useCallback((index: number) => {
    setShopState((prev) => {
      const held = prev.held[index];
      if (!held) return prev;
      // If a cart is active, hold it first (mirrors the HTML's resume()).
      const heldOut = [...prev.held];
      heldOut.splice(index, 1);
      const nextHeld =
        prev.cart.length > 0
          ? [
              ...heldOut,
              {
                cart: prev.cart,
                discount: prev.discount,
                discountMode: prev.discountMode,
                customer: prev.customer,
                priceTier: prev.priceTier,
              },
            ]
          : heldOut;
      return {
        ...prev,
        held: nextHeld,
        cart: held.cart,
        discount: held.discount,
        discountMode: held.discountMode,
        customer: held.customer,
        priceTier: held.priceTier,
      };
    });
  }, []);

  // --- live refresh ---
  const refreshFromApi = useCallback(async (): Promise<boolean> => {
    setRefreshing(true);
    try {
      const [cats, prods, balances, customers, sales] = await Promise.all([
        catalogApi.listCategories(),
        catalogApi.listProducts({ page_size: 100 }),
        inventoryApi.balances(),
        customersApi.list({ page_size: 100 }),
        posApi.listSales(),
      ]);
      const qtyById = new Map(balances.items.map((b) => [b.product_id, toNum(b.quantity)]));
      const minById = new Map(balances.items.map((b) => [b.product_id, toNum(b.minimum_stock)]));
      const products: Product[] = prods.items.map((ap, i) => ({
        id: i + 1,
        sku: ap.sku,
        name: ap.name,
        category:
          cats.find((c) => c.id === ap.category_id)?.name ?? 'Groceries',
        price: toNum(ap.selling_price),
        trade: toNum(ap.selling_price), // no wholesale field on the backend
        cost: toNum(ap.cost_price),
        qty: qtyById.get(ap.id) ?? 0,
        back: 0, // the backend has no reserve warehouse
        min: minById.get(ap.id) ?? toNum(ap.minimum_stock),
      }));
      const contacts: Contact[] = customers.items.map((c, i) => ({
        id: i + 1,
        name: c.name,
        kind: 'Customer',
        phone: c.phone ?? '',
        email: c.email ?? '',
        points: 0, // the backend has no loyalty points
        balance: 0, // the backend has no customer balances
        spent: 0,
      }));
      const liveSales: Sale[] = sales.map((s, i) => ({
        id: 10482 - i,
        customer: 0,
        payment: 'Cash',
        day: 0,
        time: s.created_at ? new Date(s.created_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '',
        items: [], // the backend returns NO line items
        total: toNum(s.total_amount),
        tax: toNum(s.tax_total),
        discount: toNum(s.discount_total),
        status: s.status === 'completed' ? 'Paid' : 'Pending',
      }));
      setShopState((prev) => ({
        ...prev,
        products,
        contacts,
        sales: liveSales,
        categories: cats.map((c) => c.name),
      }));
      setLive(true);
      return true;
    } catch {
      // Backend unreachable or session expired — keep demo data.
      setLive(false);
      return false;
    } finally {
      setRefreshing(false);
    }
  }, []);

  return (
    <ShopContext.Provider
      value={{
        ...shop,
        live,
        refreshing,
        refreshFromApi,
        setShop,
        productById,
        contactById,
        lowStock,
        skuQty,
        stockStatus,
        cartLines,
        cartTotals,
        addToCart,
        changeCartQty,
        removeFromCart,
        clearCart,
        setCartCustomer,
        setCartDiscount,
        setPriceTier,
        holdCart,
        resumeHeldCart,
        query,
        setQuery,
        category,
        setCategory,
        filter,
        setFilter,
        offset,
        setOffset,
        resetPaging,
        pageOf,
      }}
    >
      {children}
    </ShopContext.Provider>
  );
}

export function useShop(): ShopContextValue {
  const ctx = useContext(ShopContext);
  if (!ctx) throw new Error('useShop must be used inside <ShopProvider>');
  return ctx;
}
