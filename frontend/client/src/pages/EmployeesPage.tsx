import { useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';

/**
 * Employees & roles — ported from FYP-polished-v18.html (`#view-employees`,
 * "14 EMPLOYEES"). This screen had no React page before the testing phase;
 * it was the one v18 view missing from the conversion (no route, no page).
 *
 * - Header: "Employees & roles" + "Add employee" button.
 * - View switcher (Role review / Staff list): in v18 both keys show the
 *   same `#empMain` (table + review panel) — only the active button and
 *   the role-picker visibility differ. Preserved as-is.
 * - Toolbar: search + role filter + status filter (v18 `filterEmployees`).
 * - Staff table: 4 demo employees (Waqas Zahoor E-001 Owner, Sana A. E-009
 *   Manager, Hamza R. E-014 Employee (Cashier), Mariam K. E-011
 *   Accountant). Row click selects the employee and shows Role review
 *   (v18 `selectEmployee`, default selection Hamza R.).
 * - Role review panel: staff reference / status / current role / proposed
 *   role, role picker (Owner / Manager / Accountant / Employee (Cashier),
 *   default proposed Manager), Before/After permission table
 *   (Adjust stock, View stock, Manage employees — v18 `ROLE_PERMS`),
 *   "View all permissions" (rewrites its own label, as in v18),
 *   "Confirm role change" applies exactly the selected role
 *   (v18 `empConfirmBtn`; choosing Accountant can never confirm Manager),
 *   Cancel → staff list, Edit role → picker.
 * - Add employee form (Name *, Role, Staff reference). v18's submit only
 *   closed the form and showed the list; here the employee is also added
 *   to the local list (as the other React screens do for Add) and a toast
 *   confirms it. Name is required.
 * - Access denied: a Cashier role sees `#empDenied` instead of the staff
 *   list (v18 `refreshEmpAccess`). In demo mode the signed-in user is
 *   always Owner, so this only triggers with a live-backend cashier login.
 *
 * Not ported: `#empExpired` (session-expired box) — v18 only shows it via
 * `showEmpView("expired")`, which nothing in the app ever calls.
 *
 * Demo data: the staff list is prototype data, not live backend data.
 */

type Role = 'Owner' | 'Manager' | 'Accountant' | 'Employee (Cashier)';

interface Employee {
  key: string;
  name: string;
  ref: string;
  role: Role;
  status: 'Active' | 'Inactive';
}

const ROLES: Role[] = ['Owner', 'Manager', 'Accountant', 'Employee (Cashier)'];

const ROLE_PERMS: Record<Role, { adjust: boolean; manage: boolean }> = {
  Owner: { adjust: true, manage: true },
  Manager: { adjust: true, manage: false },
  Accountant: { adjust: false, manage: false },
  'Employee (Cashier)': { adjust: false, manage: false },
};

const INITIAL_EMPLOYEES: Employee[] = [
  { key: 'waqas', name: 'Waqas Zahoor', ref: 'E-001', role: 'Owner', status: 'Active' },
  { key: 'sana', name: 'Sana A.', ref: 'E-009', role: 'Manager', status: 'Active' },
  { key: 'hamza', name: 'Hamza R.', ref: 'E-014', role: 'Employee (Cashier)', status: 'Active' },
  { key: 'mariam', name: 'Mariam K.', ref: 'E-011', role: 'Accountant', status: 'Active' },
];

type SubView = 'review' | 'list' | 'picker';

export default function EmployeesPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const reviewRef = useRef<HTMLDivElement>(null);

  const [employees, setEmployees] = useState<Employee[]>(INITIAL_EMPLOYEES);
  const [selKey, setSelKey] = useState('hamza');
  const [subView, setSubView] = useState<SubView>('review');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('All roles');
  const [statusFilter, setStatusFilter] = useState('All');
  const [proposed, setProposed] = useState<Role>('Manager');
  const [doneMsg, setDoneMsg] = useState('');
  const [permsNote, setPermsNote] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [formName, setFormName] = useState('');
  const [formRole, setFormRole] = useState<Role>('Employee (Cashier)');
  const [formRef, setFormRef] = useState('');
  const [nameError, setNameError] = useState('');

  const denied = user?.role === 'cashier';
  const selected = employees.find((e) => e.key === selKey) ?? employees[0];

  const visible = useMemo(() => {
    const q = search.toLowerCase().trim();
    return employees.filter(
      (e) =>
        (!q || e.name.toLowerCase().includes(q) || e.ref.toLowerCase().includes(q)) &&
        (roleFilter === 'All roles' || e.role === roleFilter) &&
        (statusFilter === 'All' || e.status === statusFilter),
    );
  }, [employees, search, roleFilter, statusFilter]);

  function flashReview() {
    const el = reviewRef.current;
    if (!el) return;
    el.classList.remove('nd-flash-card');
    void el.offsetWidth;
    el.classList.add('nd-flash-card');
    setTimeout(() => el.classList.remove('nd-flash-card'), 1900);
  }

  function selectEmployee(key: string) {
    setSelKey(key);
    setDoneMsg('');
    setSubView('review');
    flashReview();
  }

  function handleConfirm() {
    if (!selected) return;
    if (proposed === selected.role) {
      setDoneMsg(`No change. ${selected.name} (${selected.ref}) is already ${proposed}.`);
      return;
    }
    const next = proposed;
    setEmployees((list) =>
      list.map((e) => (e.key === selected.key ? { ...e, role: next } : e)),
    );
    setDoneMsg(
      `Role change confirmed. ${selected.name} (${selected.ref}) is now ${next}. ` +
        `Adjust stock is ${ROLE_PERMS[next].adjust ? 'now allowed' : 'not allowed'}; ` +
        `Manage employees stays ${ROLE_PERMS[next].manage ? 'Yes' : 'No'}.`,
    );
    flashReview();
  }

  function handleAddSubmit(e: FormEvent) {
    e.preventDefault();
    const name = formName.trim();
    if (!name) {
      setNameError('Enter the employee name.');
      return;
    }
    setNameError('');
    const ref = formRef.trim() || `E-${String(15 + employees.length).padStart(3, '0')}`;
    const key = `emp-${Date.now()}`;
    setEmployees((list) => [
      ...list,
      { key, name, ref, role: formRole, status: 'Active' },
    ]);
    setFormName('');
    setFormRole('Employee (Cashier)');
    setFormRef('');
    setFormOpen(false);
    setSubView('list');
    setSelKey(key);
    showToast(`Employee added — ${name}`);
  }

  const before = selected ? ROLE_PERMS[selected.role] : ROLE_PERMS['Employee (Cashier)'];
  const after = ROLE_PERMS[proposed];
  const adjustChanged = before.adjust !== after.adjust;
  const manageChanged = before.manage !== after.manage;

  return (
    <div className="viewbox">
      <div className="view active" id="view-employees">
        <div className="view-head">
          <div>
            <h3>Employees &amp; roles</h3>
            <p>
              Staff access for <span>Al-Noor General Store</span>. No passwords, pay details
              or full contact numbers are shown here.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            id="empAddBtn"
            onClick={() => setFormOpen((v) => !v)}
          >
            Add employee
          </button>
        </div>

        <p className="hint" style={{ marginBottom: 12 }}>
          <span className="tag amber">Demo data</span> The staff list is prototype data,
          not live backend data.
        </p>

        <div className="viewswitch" role="group" aria-label="Employee views">
          <span className="vs-label">View</span>
          <button
            type="button"
            className={`vs-btn${subView !== 'list' ? ' active' : ''}`}
            onClick={() => setSubView('review')}
          >
            Role review
          </button>
          <button
            type="button"
            className={`vs-btn${subView === 'list' ? ' active' : ''}`}
            onClick={() => setSubView('list')}
          >
            Staff list
          </button>
        </div>

        {denied ? (
          <div id="empDenied" className="errbox">
            Access denied. Restricted controls are hidden for your role.{' '}
            <button
              type="button"
              className="btn btn-sm"
              style={{ marginLeft: 8 }}
              onClick={() => setSubView('list')}
            >
              Back to staff list
            </button>
          </div>
        ) : (
          <div id="empMain" className="split split-60">
            <div>
              <div className="toolbar">
                <div className="field" style={{ flex: 1, minWidth: 160 }}>
                  <label htmlFor="empSearch">Employee search</label>
                  <input
                    type="search"
                    id="empSearch"
                    placeholder="Search staff"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="empRoleFilter">Role</label>
                  <select
                    id="empRoleFilter"
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value)}
                  >
                    <option>All roles</option>
                    {ROLES.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="empStatusFilter">Status</label>
                  <select
                    id="empStatusFilter"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                  >
                    <option>All</option>
                    <option>Active</option>
                    <option>Inactive</option>
                  </select>
                </div>
              </div>
              <div className="table-wrap no-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Role</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((e) => (
                      <tr
                        key={e.key}
                        className={`clickable${e.key === selKey ? ' selected' : ''}`}
                        onClick={() => selectEmployee(e.key)}
                      >
                        <td>
                          <span className="emp-person">
                            {e.key === 'waqas' && (
                              <span className="avatar avatar-light">
                                <span>W</span>
                              </span>
                            )}
                            <b>{e.name}</b>
                          </span>
                        </td>
                        <td>
                          <span className="emp-role-cell">{e.role}</span>
                        </td>
                        <td>
                          <span className="status ok">{e.status}</span>
                        </td>
                      </tr>
                    ))}
                    {visible.length === 0 && (
                      <tr>
                        <td colSpan={3} className="hint">
                          No staff match the current filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {selected && (
              <div className="panel" id="empReview" ref={reviewRef}>
                <h4 id="empDetailTitle">Role review — {selected.name}</h4>
                <div className="kv" style={{ marginTop: 8 }}>
                  <div className="row">
                    <span>Staff reference</span>
                    <b id="empRefVal">{selected.ref}</b>
                  </div>
                  <div className="row">
                    <span>Status</span>
                    <b>{selected.status}</b>
                  </div>
                  <div className="row">
                    <span>Current role</span>
                    <b id="empCurrentRole">{selected.role}</b>
                  </div>
                  <div className="row">
                    <span>Proposed role</span>
                    <b id="empProposedRole">{proposed}</b>
                  </div>
                </div>

                {subView === 'picker' && (
                  <div id="empPicker" style={{ marginTop: 12 }}>
                    <p className="label11" style={{ marginBottom: 6 }}>
                      Role picker
                    </p>
                    <div style={{ display: 'grid', gap: 6 }} id="empPickerList">
                      {ROLES.map((r) => (
                        <label
                          key={r}
                          style={{
                            display: 'flex',
                            gap: 10,
                            alignItems: 'center',
                            border: `1px solid ${proposed === r ? 'var(--teal)' : 'var(--border)'}`,
                            borderRadius: 10,
                            padding: '10px 12px',
                            minHeight: 48,
                            background: proposed === r ? 'var(--mint)' : '',
                          }}
                        >
                          <input
                            type="radio"
                            name="empRolePick"
                            value={r}
                            checked={proposed === r}
                            onChange={() => setProposed(r)}
                          />
                          {r}
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <p className="label11" style={{ margin: '14px 0 6px' }}>
                  Access — changed permission first
                </p>
                <div className="table-wrap no-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Permission</th>
                        <th>Before</th>
                        <th>After</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className={adjustChanged ? 'selected' : ''}>
                        <td>
                          <b>Adjust stock</b>{' '}
                          {adjustChanged && <span className="tag amber">Changed</span>}
                        </td>
                        <td id="empPermAdjBefore">{before.adjust ? 'Yes' : 'No'}</td>
                        <td>
                          <b id="empPermAdjAfter">{after.adjust ? 'Yes' : 'No'}</b>
                        </td>
                      </tr>
                      <tr>
                        <td>View stock</td>
                        <td>Yes</td>
                        <td>Yes</td>
                      </tr>
                      <tr className={manageChanged ? 'selected' : ''}>
                        <td>
                          Manage employees{' '}
                          {manageChanged && <span className="tag amber">Changed</span>}
                        </td>
                        <td id="empPermManageBefore">{before.manage ? 'Yes' : 'No'}</td>
                        <td id="empPermManageAfter">{after.manage ? 'Yes' : 'No'}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p className="hint" style={{ marginTop: 8 }} id="empAllPermsLink">
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    id="empAllPermsBtn"
                    onClick={() => setPermsNote(true)}
                  >
                    {permsNote
                      ? 'All permissions shown above — View stock, Adjust stock, Manage employees.'
                      : 'View all permissions'}
                  </button>
                </p>
                <p className="hint">
                  The current role stays <b>{selected.role}</b> until the change is
                  confirmed and accepted. Selecting a role never authorises an action on
                  its own.
                </p>
                <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    id="empConfirmBtn"
                    onClick={handleConfirm}
                  >
                    Confirm role change
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setSubView('list')}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet"
                    onClick={() => setSubView('picker')}
                  >
                    Edit role
                  </button>
                </div>
                {doneMsg && (
                  <p className="hint" id="empDoneMsg" style={{ marginTop: 10 }}>
                    <b>{doneMsg.startsWith('No change.') ? 'No change.' : 'Role change confirmed.'}</b>{' '}
                    {doneMsg.replace(/^(No change\.|Role change confirmed\.)\s*/, '')}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {formOpen && (
          <form className="form-panel open" id="empForm" onSubmit={handleAddSubmit}>
            <button
              type="button"
              className="fp-back"
              onClick={() => setFormOpen(false)}
            >
              ← Back
            </button>
            <h4 style={{ marginBottom: 12 }}>Add employee</h4>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="nemName">Name *</label>
                <input
                  type="text"
                  id="nemName"
                  placeholder="Employee name"
                  value={formName}
                  onChange={(e) => {
                    setFormName(e.target.value);
                    setNameError('');
                  }}
                />
                {nameError && <p className="ferr show">{nameError}</p>}
              </div>
              <div className="field">
                <label htmlFor="nemRole">Role</label>
                <select
                  id="nemRole"
                  value={formRole}
                  onChange={(e) => setFormRole(e.target.value as Role)}
                >
                  <option>Employee (Cashier)</option>
                  <option>Manager</option>
                  <option>Accountant</option>
                  <option>Owner</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="nemRef">Staff reference</label>
                <input
                  type="text"
                  id="nemRef"
                  placeholder="e.g. E-015"
                  value={formRef}
                  onChange={(e) => setFormRef(e.target.value)}
                />
              </div>
            </div>
            <div className="form-actions">
              <button type="submit" className="btn btn-primary">
                Save employee
              </button>
              <button
                type="button"
                className="btn"
                id="empFormCancel"
                onClick={() => setFormOpen(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
