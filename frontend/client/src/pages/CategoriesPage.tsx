import { useMemo, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { DEMO_CATEGORIES } from '../data/demo';
import type { Category } from '../types';
import { useToast } from '../hooks/useToast';

/**
 * Categories screen — ported from FYP-polished-v18.html (`#view-categories`,
 * `CT_CATS`, `ctRenderList` / `ctSelect` / `ctShowForm`).
 *
 * - 4 KPI cards, computed from the category list like v18's
 *   `ctRenderKpis` (total categories, active products = sum of counts,
 *   low-stock items = sum of lowStock, empty categories = count 0).
 * - Table (same `.pr-table` 30/14/13/10/13/20 layout as Products) with the
 *   icon badge, product count, stock value, low-stock count, status pill
 *   and pencil Edit / Remove per row. Status is derived exactly like v18's
 *   `ctStatusOf`: 0 products → Empty, any low-stock item → Low stock,
 *   else Active.
 * - Row click selects the category and shows its products in the card
 *   below (v18 `ctSelect` → `#ctProdBody`); an empty category shows the
 *   "No products in this category yet." empty state.
 * - Edit opens the Rename form (name change notes it applies to all
 *   products in the category); Remove opens the Delete form, which blocks
 *   deletion while products use the category (v18 in-use guard) and only
 *   offers the Delete button for empty categories. Add opens the new
 *   form. All three keep the list, detail and KPIs in sync, as in v18.
 * - Data is the 5 demo categories from CT_CATS, labelled "Demo data".
 *   (No shared store exists in the scaffold, so a rename here does not
 *   rewrite the product rows on the Products page — see the handoff note.)
 */

const PENCIL_SVG = (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z" />
  </svg>
);

const SEARCH_SVG = (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="#6B7280"
    strokeWidth="2"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.8-3.8" />
  </svg>
);

const BACK_SVG = (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M19 12H5" />
    <path d="m12 19-7-7 7-7" />
  </svg>
);

/** v18 `CT_ICONS` — the coloured glyph inside each category badge. */
function CategoryIcon({ icon }: { icon: string }) {
  switch (icon) {
    case 'wheat':
      return (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#92400E" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 22v-8" />
          <path d="M12 14c0-3-2-5-5-5 0 3 2 5 5 5z" />
          <path d="M12 14c0-3 2-5 5-5 0 3-2 5-5 5z" />
          <path d="M12 9C12 6 10 4 7 4c0 3 2 5 5 5z" />
          <path d="M12 9c0-3 2-5 5-5 0 3-2 5-5 5z" />
        </svg>
      );
    case 'spray':
      return (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#065F46" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 21h4a1 1 0 0 0 1-1v-8H9v8a1 1 0 0 0 1 1z" />
          <path d="M12 12V8" />
          <path d="M9 8h6l1.2-3.2H20" />
          <path d="M10.5 16h3" />
        </svg>
      );
    case 'milk':
      return (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#1E40AF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 3h4v3l1.5 3v10.5A1.5 1.5 0 0 1 14 21h-4a1.5 1.5 0 0 1-1.5-1.5V9L10 6z" />
          <path d="M8.5 13.5h7" />
        </svg>
      );
    case 'pump':
      return (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#9D174D" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="9" y="10" width="6.5" height="11" rx="1.5" />
          <path d="M12.2 10V7" />
          <path d="M11 7V4.5h7V7" />
        </svg>
      );
    default:
      return (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#57534E" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M3 10h18M8 3v4M16 3v4" />
        </svg>
      );
  }
}

/** v18 `ctStatusOf`. */
function categoryStatus(c: Category): { label: string; cls: 'out' | 'low' | 'in' } {
  if (c.count === 0) return { label: 'Empty', cls: 'out' };
  if (c.lowStock > 0) return { label: 'Low stock', cls: 'low' };
  return { label: 'Active', cls: 'in' };
}

function cloneCategories(): Category[] {
  return DEMO_CATEGORIES.map((c) => ({
    ...c,
    products: c.products.map((p) => ({ ...p })),
  }));
}

type FormMode = 'new' | 'rename' | 'delete';

export default function CategoriesPage() {
  const { showToast } = useToast();

  const [cats, setCats] = useState<Category[]>(cloneCategories);
  const [selectedName, setSelectedName] = useState('Household');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All Statuses');
  const [formMode, setFormMode] = useState<FormMode | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [nameError, setNameError] = useState('');

  const selected = cats.find((c) => c.name === selectedName) ?? cats[0] ?? null;

  const kpis = useMemo(() => {
    let active = 0;
    let low = 0;
    let empty = 0;
    cats.forEach((c) => {
      active += c.count;
      low += c.lowStock;
      if (c.count === 0) empty += 1;
    });
    return { total: cats.length, active, low, empty };
  }, [cats]);

  const visible = useMemo(() => {
    const q = search.toLowerCase();
    return cats.filter((c) => {
      const nameOk = c.name.toLowerCase().includes(q);
      const stOk =
        statusFilter === 'All Statuses' || categoryStatus(c).label === statusFilter;
      return nameOk && stOk;
    });
  }, [cats, search, statusFilter]);

  const filtersOn = search !== '' || statusFilter !== 'All Statuses';
  const showing = `Showing ${visible.length ? `1–${visible.length}` : '0'} of ${
    filtersOn ? visible.length : cats.length
  }`;

  function selectCategory(name: string) {
    setSelectedName(name);
    setFormMode(null);
    setNameError('');
  }

  function handleRowKeyDown(e: KeyboardEvent<HTMLTableRowElement>, name: string) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    selectCategory(name);
  }

  function openForm(mode: FormMode, name: string) {
    setSelectedName(name);
    setFormMode(mode);
    setNameError('');
    setNameInput(mode === 'rename' ? name : '');
  }

  function closeForm() {
    setFormMode(null);
    setNameError('');
  }

  function handleSave() {
    if (!formMode || formMode === 'delete') return;
    const name = nameInput.trim();
    if (!name) {
      setNameError('Category name is required');
      return;
    }
    if (formMode === 'rename') {
      if (name === selectedName) {
        closeForm();
        return;
      }
      if (cats.some((c) => c.name === name)) {
        showToast(`A category named ${name} already exists`);
        return;
      }
      const old = selectedName;
      setCats((prev) => prev.map((c) => (c.name === old ? { ...c, name } : c)));
      setSelectedName(name);
      closeForm();
      showToast(`Category renamed — ${old} is now ${name}`);
      return;
    }
    // formMode === 'new'
    if (cats.some((c) => c.name === name)) {
      showToast(`A category named ${name} already exists`);
      return;
    }
    const created: Category = {
      name,
      count: 0,
      badge: '#F3F0E6',
      icon: 'cal',
      stockValue: 'Rs. 0',
      lowStock: 0,
      updated: '—',
      products: [],
    };
    setCats((prev) => [...prev, created]);
    setSelectedName(name);
    closeForm();
    showToast(`Category added — ${name}`);
  }

  function handleDelete() {
    if (!selected || selected.count > 0) return;
    const name = selected.name;
    const remaining = cats.filter((c) => c.name !== name);
    setCats(remaining);
    setSelectedName(remaining[0]?.name ?? '');
    closeForm();
    showToast(`Category deleted — ${name}`);
  }

  function clearFilters() {
    setSearch('');
    setStatusFilter('All Statuses');
  }

  return (
    <div className="viewbox">
      <div className="view active" id="view-categories">
        <div className="ct-head">
          <div>
            <h1>Categories</h1>
            <p>
              Manage product groups and stock levels across {kpis.active} active products
            </p>
          </div>
          <button
            type="button"
            className="ct-add"
            id="ctAddBtn"
            onClick={() => openForm('new', selectedName)}
          >
            + Add Category
          </button>
        </div>

        <div className="ct-kpis">
          <div className="ct-kpi">
            <div className="ct-kpi-label">Total Categories</div>
            <div className="ct-kpi-value" id="ctKpiTotal">
              {kpis.total}
            </div>
          </div>
          <div className="ct-kpi">
            <div className="ct-kpi-label">Active Products</div>
            <div className="ct-kpi-value" id="ctKpiActive">
              {kpis.active}
            </div>
          </div>
          <div className="ct-kpi">
            <div className="ct-kpi-label">Low Stock Items</div>
            <div className="ct-kpi-value" id="ctKpiLow">
              {kpis.low}
            </div>
          </div>
          <div className="ct-kpi">
            <div className="ct-kpi-label">Empty Categories</div>
            <div className="ct-kpi-value" id="ctKpiEmpty">
              {kpis.empty}
            </div>
          </div>
        </div>

        <div className="ct-body">
          <div className="pr-card" id="ctMain">
            <div className="pr-toolbar">
              <label className="pr-search">
                {SEARCH_SVG}
                <input
                  type="search"
                  id="ctSearch"
                  placeholder="Search categories..."
                  aria-label="Search categories"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <select
                className="pr-select status"
                id="ctStatusFilter"
                aria-label="Status filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="All Statuses">All statuses</option>
                <option value="Active">Active</option>
                <option value="Low Stock">Low stock</option>
                <option value="Empty">Empty</option>
              </select>
              <span className="pr-count" id="ctCount">
                {visible.length} categor{visible.length === 1 ? 'y' : 'ies'}
              </span>
              <span
                className="tag amber"
                title="The backend is unreachable — showing demo categories, not live data"
              >
                Demo data
              </span>
            </div>
            <table className="pr-table">
              <colgroup>
                <col style={{ width: '30%' }} />
                <col style={{ width: '14%' }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: '20%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Products</th>
                  <th>Stock value</th>
                  <th>Low stock</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody id="ctRows">
                {visible.map((c) => {
                  const st = categoryStatus(c);
                  return (
                    <tr
                      key={c.name}
                      data-ctrow={c.name}
                      tabIndex={0}
                      className={c.name === selectedName ? 'selected' : undefined}
                      onClick={() => selectCategory(c.name)}
                      onKeyDown={(e) => handleRowKeyDown(e, c.name)}
                    >
                      <td className="pr-pname">
                        <span className="ct-cell-badge" style={{ background: c.badge }}>
                          <CategoryIcon icon={c.icon} />
                        </span>
                        {c.name}
                      </td>
                      <td className="pr-stock">{c.count}</td>
                      <td>{c.stockValue}</td>
                      <td>{c.lowStock}</td>
                      <td>
                        <span className={`pr-status ${st.cls}`}>{st.label}</span>
                      </td>
                      <td className="pr-act">
                        <button
                          type="button"
                          className="pr-row-edit"
                          onClick={(e) => {
                            e.stopPropagation();
                            openForm('rename', c.name);
                          }}
                        >
                          {PENCIL_SVG}Edit
                        </button>
                        <button
                          type="button"
                          className="pr-row-remove"
                          onClick={(e) => {
                            e.stopPropagation();
                            openForm('delete', c.name);
                          }}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {visible.length === 0 && (
              <p className="pr-nomatch" id="ctNoMatch">
                No categories match the current search and filters.{' '}
                <button type="button" id="ctClearFilters" onClick={clearFilters}>
                  Clear search &amp; filters
                </button>
              </p>
            )}
            <div className="pr-foot">
              <span className="pr-showing" id="ctShowing">
                {showing}
              </span>
              <span className="pr-tip">Tip: click a category to see its products.</span>
            </div>
          </div>

          {formMode ? (
            <div className="ct-formcard" id="ctFormCard">
              <button type="button" className="fp-back" id="ctFormBack" onClick={closeForm}>
                {BACK_SVG}Back
              </button>
              <h3 id="ctFormTitle">
                {formMode === 'rename'
                  ? `Rename category — ${selectedName}`
                  : formMode === 'delete'
                    ? `Delete category — ${selectedName}`
                    : 'Add category'}
              </h3>
              {formMode === 'rename' && selected && (
                <div className="note" id="ctRenameNote" style={{ marginBottom: 12 }}>
                  Renaming <b id="ctRenameName">{selectedName}</b> updates the category
                  name on all <b id="ctRenameCount">{selected.count} products</b> in it.
                  Products themselves do not change.
                </div>
              )}
              {formMode === 'delete' && selected && selected.count === 0 && (
                <p id="ctDeleteText" style={{ marginBottom: 12 }}>
                  Delete the empty category <b id="ctDeleteName">{selectedName}</b>? It
                  has no products. This cannot be undone.
                </p>
              )}
              {formMode === 'delete' && selected && selected.count > 0 && (
                <div className="note" id="ctInUse" style={{ marginBottom: 12 }}>
                  <span id="ctInUseText">
                    {selected.count} products use this category ({selectedName}).
                  </span>
                  <br />
                  Deletion is not available while products use this category.
                </div>
              )}
              {formMode !== 'delete' && (
                <div className="field" id="ctNameField" style={{ maxWidth: 420 }}>
                  <label htmlFor="ctNameInput">Category name *</label>
                  <input
                    type="text"
                    id="ctNameInput"
                    placeholder="Category name"
                    autoComplete="off"
                    value={nameInput}
                    onChange={(e) => {
                      setNameInput(e.target.value);
                      setNameError('');
                    }}
                  />
                  {nameError && <p className="ferr show">{nameError}</p>}
                </div>
              )}
              <div className="form-actions">
                {formMode !== 'delete' && (
                  <button type="button" className="btn btn-primary" id="ctSaveBtn" onClick={handleSave}>
                    Save
                  </button>
                )}
                {formMode === 'delete' && selected && selected.count === 0 && (
                  <button
                    type="button"
                    className="btn"
                    id="ctDeleteBtn"
                    style={{ background: 'var(--red)', borderColor: 'var(--red)', color: '#fff' }}
                    onClick={handleDelete}
                  >
                    Delete category
                  </button>
                )}
                <button type="button" className="btn" id="ctCancelBtn" onClick={closeForm}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            selected && (
              <div id="ctDetailWrap">
                <div className="ct-prodcard">
                  <h3 id="ctProdTitle">Products in {selected.name}</h3>
                  {selected.products.length > 0 ? (
                    <table className="ct-table" id="ctTable">
                      <thead>
                        <tr>
                          <th>Product</th>
                          <th>SKU</th>
                          <th>Stock</th>
                          <th>Price</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody id="ctProdBody">
                        {selected.products.map((p) => (
                          <tr key={p.sku}>
                            <td className="ct-pname">{p.name}</td>
                            <td className="ct-sku">{p.sku}</td>
                            <td>{p.stock}</td>
                            <td>{p.price}</td>
                            <td>
                              <span className={`ct-pill ${p.cls}`}>{p.status}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div className="ct-empty" id="ctEmpty">
                      No products in this category yet.
                    </div>
                  )}
                </div>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
