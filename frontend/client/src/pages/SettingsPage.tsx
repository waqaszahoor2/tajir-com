/**
 * Settings screen — ported from FYP-polished-v18.html (view-settings).
 *
 * Store Profile card (binds to the shared store record, persisted in
 * sessionStorage under 'smartTajirStore' exactly as v18 does) and
 * Preferences card: Assistant Language select #stLangSel (English / Urdu /
 * Roman Urdu, Roman Urdu selected by default), Currency, Low-Stock Alerts
 * and Automatic Local Backup switches, and "Open Backup & Restore →".
 * "My Profile" opens the shared profile modal (display name + photo,
 * stored only in this browser's sessionStorage, v18 `smartTajirProfile`).
 *
 * The language choice is persisted to localStorage (see
 * src/components/assistantLanguage.ts) so the voice service can read it
 * for its Whisper language hint: 'ur' for Urdu, 'en' for English, '' (auto)
 * for Roman Urdu.
 *
 * Backend: GET /api/v1/settings is attempted to prefill the store fields,
 * and PUT /api/v1/settings (`settingsApi.save`) is attempted when store
 * details are saved in live mode. A failed save is reported as a failure —
 * the displayed values are not updated and no success toast is shown.
 * In demo mode the store is saved locally (v18 behaviour).
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { settingsApi } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { DEMO_STORE } from '../data/demo';
import {
  readAssistantLanguage,
  saveAssistantLanguage,
  type AssistantLanguage,
} from '../components/assistantLanguage';

const STORE_KEY = 'smartTajirStore';
const PROFILE_KEY = 'smartTajirProfile';

interface StoredStore {
  name: string;
  city: string;
  address: string;
}

interface StoredProfile {
  name: string;
  photo: string;
}

function readStoredStore(): StoredStore {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredStore>;
      if (parsed?.name && parsed?.city) {
        return { name: parsed.name, city: parsed.city, address: parsed.address ?? '' };
      }
    }
  } catch {
    // Corrupt storage — fall through to the demo store.
  }
  return { ...DEMO_STORE };
}

function readStoredProfile(): StoredProfile {
  try {
    const raw = sessionStorage.getItem(PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredProfile>;
      if (parsed?.name) return { name: parsed.name, photo: parsed.photo ?? '' };
    }
  } catch {
    // Ignore.
  }
  return { name: 'Waqas Zahoor', photo: '' };
}

function profileInitial(name: string): string {
  const t = name.trim();
  return t ? t.charAt(0).toUpperCase() : 'W';
}

const TAX_OPTIONS = ['5% GST', '0% (No tax)', '17% GST'];

export default function SettingsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useToast();

  // v18 `stSyncStore`: the settings card shows "Green Mart Store" unless a
  // custom store name (different from the demo store) was saved.
  const [store, setStore] = useState<StoredStore>(() => readStoredStore());
  const [storeTax, setStoreTax] = useState('5% GST');
  const [language, setLanguage] = useState<AssistantLanguage>(() => readAssistantLanguage());
  const [currency, setCurrency] = useState('Rs. (PKR)');
  const [alertsOn, setAlertsOn] = useState(true);
  const [autoBackupOn, setAutoBackupOn] = useState(true);
  const [liveSettings, setLiveSettings] = useState(false);

  const [storeModalOpen, setStoreModalOpen] = useState(false);
  const [storeNameInput, setStoreNameInput] = useState('');
  const [storeTaxInput, setStoreTaxInput] = useState('5% GST');
  const [storeNameError, setStoreNameError] = useState(false);

  const [profile, setProfile] = useState<StoredProfile>(() => readStoredProfile());
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileNameInput, setProfileNameInput] = useState('');
  const [pendingPhoto, setPendingPhoto] = useState('');
  const [profileNameError, setProfileNameError] = useState(false);
  const [profilePhotoError, setProfilePhotoError] = useState('');
  const photoInputRef = useRef<HTMLInputElement>(null);

  const displayStoreName =
    store.name && store.name !== DEMO_STORE.name ? store.name : 'Green Mart Store';

  useEffect(() => {
    let cancelled = false;
    settingsApi
      .get()
      .then((s) => {
        if (cancelled) return;
        setLiveSettings(true);
        setStore((prev) => ({
          name: s.storeName || prev.name,
          city: s.storeCity || prev.city,
          address: s.storeAddress ?? prev.address,
        }));
        if (s.currency) setCurrency(s.currency);
        if (typeof s.lowStockAlerts === 'boolean') setAlertsOn(s.lowStockAlerts);
      })
      .catch(() => {
        // Backend unreachable — stay with the local/demo store values.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function openStoreModal() {
    setStoreNameInput(displayStoreName);
    setStoreTaxInput(storeTax);
    setStoreNameError(false);
    setStoreModalOpen(true);
  }

  async function submitStoreForm(e: React.FormEvent) {
    e.preventDefault();
    const name = storeNameInput.trim();
    setStoreNameError(!name);
    if (!name) return;
    const tax = storeTaxInput;
    if (liveSettings) {
      try {
        await settingsApi.save({ storeName: name });
      } catch {
        showToast('Could not save store settings — the backend did not accept the change. Nothing was saved.', 4000);
        return;
      }
    }
    const next: StoredStore = { name, city: store.city, address: store.address };
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable — the change still shows for this session.
    }
    setStore(next);
    setStoreTax(tax);
    setStoreModalOpen(false);
    showToast(`Store details updated — ${name}`);
  }

  function openProfile() {
    setProfileNameInput(profile.name);
    setPendingPhoto(profile.photo);
    setProfileNameError(false);
    setProfilePhotoError('');
    if (photoInputRef.current) photoInputRef.current.value = '';
    setProfileModalOpen(true);
  }

  function handlePhotoFile(file: File | undefined) {
    if (!file) return;
    const fail = (msg: string) => setProfilePhotoError(msg);
    setProfilePhotoError('');
    const okTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!okTypes.includes(file.type) && !file.type.startsWith('image/')) {
      fail('Please choose an image file — JPG, PNG or WebP.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      const img = new Image();
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          const side = Math.min(w, h);
          const sx = (w - side) / 2;
          const sy = (h - side) / 2;
          const out = Math.min(256, side);
          const canvas = document.createElement('canvas');
          canvas.width = out;
          canvas.height = out;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, sx, sy, side, side, 0, 0, out, out);
          setPendingPhoto(canvas.toDataURL('image/jpeg', 0.82));
        } catch {
          setPendingPhoto(dataUrl);
        }
      };
      img.onerror = () => fail('That photo could not be read. Please try another image.');
      img.src = dataUrl;
    };
    reader.onerror = () => fail('That photo could not be read. Please try another image.');
    reader.readAsDataURL(file);
  }

  function submitProfileForm(e: React.FormEvent) {
    e.preventDefault();
    const name = profileNameInput.trim();
    setProfileNameError(!name);
    if (!name) return;
    const next: StoredProfile = { name, photo: pendingPhoto };
    try {
      sessionStorage.setItem(PROFILE_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable — the change still shows for this session.
    }
    setProfile(next);
    setProfileModalOpen(false);
    showToast(`Profile updated — ${name}`);
  }

  function handleLanguageChange(value: AssistantLanguage) {
    setLanguage(value);
    saveAssistantLanguage(value);
  }

  return (
    <div className="view active" id="view-settings">
      <div className="st-grid">
        <div className="st-card">
          <div className="st-card-head">
            <div className="st-head-left">
              <span className="st-badge" style={{ background: '#DCFCE7' }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#15803D" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9h18v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M3 9l2.5-5h13L21 9" /><path d="M9 21v-6h6v6" /></svg>
              </span>
              <div>
                <p className="st-head-kicker">Store Profile</p>
                <h3 id="stStoreNameHead">{displayStoreName}</h3>
              </div>
            </div>
            <span className="st-pill">Offline-First · Local Data</span>
          </div>
          <div className="st-kvrows">
            <div className="st-kv"><span>Store Name</span><b id="stKvStoreName">{displayStoreName}</b></div>
            <div className="st-kv"><span>Signed In As</span><b>{user?.name ?? user?.username ?? 'Ali Raza'}</b></div>
            <div className="st-kv"><span>Mode</span><b>Local Device Storage</b></div>
            <div className="st-kv"><span>Default Tax</span><b id="stKvTax">{storeTax}</b></div>
          </div>
          <div className="st-btnrow">
            <button type="button" className="st-btn-primary" id="stEditStoreBtn" onClick={openStoreModal}>
              Edit Store Details
            </button>
            <button type="button" className="st-btn-light" onClick={openProfile}>
              My Profile
            </button>
          </div>
        </div>
        <div className="st-card">
          <div className="st-card-head">
            <div className="st-head-left">
              <span className="st-badge" style={{ background: '#E7F3E2' }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#166534" strokeWidth="1.8" strokeLinecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2.2" /><circle cx="10" cy="17" r="2.2" /></svg>
              </span>
              <h3>Preferences</h3>
            </div>
          </div>
          <div className="st-kvrows">
            <div className="st-kv">
              <span>Assistant Language</span>
              <select
                id="stLangSel"
                className="st-select"
                aria-label="Assistant language"
                value={language}
                onChange={(e) => handleLanguageChange(e.target.value as AssistantLanguage)}
              >
                <option value="English">English</option>
                <option value="Urdu">اردو</option>
                <option value="Roman Urdu">Roman Urdu</option>
              </select>
            </div>
            <div className="st-kv">
              <span>Currency</span>
              <select
                id="stCurrSel"
                className="st-select"
                aria-label="Currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                <option>Rs. (PKR)</option>
                <option disabled>$ (USD)</option>
                <option disabled>€ (EUR)</option>
              </select>
            </div>
            <div className="st-kv">
              <span>Low-Stock Alerts</span>
              <button
                type="button"
                className={`st-switch${alertsOn ? ' on' : ''}`}
                id="stSwAlerts"
                role="switch"
                aria-checked={alertsOn}
                aria-label="Low-stock alerts"
                onClick={() => setAlertsOn((v) => !v)}
              >
                <span className="st-knob" />
              </button>
            </div>
            <div className="st-kv">
              <span>Automatic Local Backup</span>
              <button
                type="button"
                className={`st-switch${autoBackupOn ? ' on' : ''}`}
                id="stSwBackup"
                role="switch"
                aria-checked={autoBackupOn}
                aria-label="Automatic local backup"
                onClick={() => setAutoBackupOn((v) => !v)}
              >
                <span className="st-knob" />
              </button>
            </div>
          </div>
          <button type="button" className="st-btn-outline" id="stBackupBtn" onClick={() => navigate('/backup')}>
            Open Backup &amp; Restore →
          </button>
          <button type="button" className="st-btn-outline" id="stEmployeesBtn" onClick={() => navigate('/employees')} style={{ marginTop: 8 }}>
            Employees &amp; roles →
          </button>
        </div>
      </div>

      {storeModalOpen && (
        <div className="modal-back show" id="stModal" onClick={(e) => { if (e.target === e.currentTarget) setStoreModalOpen(false); }}>
          <div className="modal-card st-modal-card">
            <h4>Edit Store Details</h4>
            <form id="stForm" noValidate onSubmit={submitStoreForm}>
              <div className="field" style={{ marginTop: 14 }}>
                <label htmlFor="stNameInput">Store Name *</label>
                <input
                  type="text"
                  id="stNameInput"
                  placeholder="Store name"
                  autoComplete="organization"
                  value={storeNameInput}
                  onChange={(e) => { setStoreNameInput(e.target.value); if (e.target.value.trim()) setStoreNameError(false); }}
                />
                <p className={`ferr${storeNameError ? ' show' : ''}`}>Store name is required.</p>
              </div>
              <div className="field" style={{ marginTop: 12 }}>
                <label htmlFor="stTaxSel">Default Tax</label>
                <select id="stTaxSel" value={storeTaxInput} onChange={(e) => setStoreTaxInput(e.target.value)}>
                  {TAX_OPTIONS.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div className="st-modal-actions">
                <button type="submit" className="btn btn-primary">Save changes</button>
                <button type="button" className="btn" onClick={() => setStoreModalOpen(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {profileModalOpen && (
        <div className="modal-back show" id="profileModal" role="dialog" aria-modal="true" aria-labelledby="profileModalTitle" onClick={(e) => { if (e.target === e.currentTarget) setProfileModalOpen(false); }}>
          <div className="modal-card profile-modal-card">
            <h4 id="profileModalTitle">My profile</h4>
            <p className="hint" style={{ marginTop: 6 }}>
              Your name and photo are how you appear in this shop — in the sidebar, on your phone header, and in Employees &amp; roles. Your role stays Owner.
            </p>
            <form id="profileForm" noValidate onSubmit={submitProfileForm}>
              <div className="profile-preview-wrap">
                <span className="avatar avatar-lg avatar-light">
                  <span style={{ display: pendingPhoto ? 'none' : '' }}>{profileInitial(profileNameInput)}</span>
                  {pendingPhoto && <img src={pendingPhoto} alt="Your profile photo preview" />}
                </span>
                <span className="hint">
                  {pendingPhoto ? 'Your photo — shown as a circle everywhere' : 'Initials shown when no photo is added'}
                </span>
              </div>
              <div className="field" style={{ marginTop: 8 }}>
                <label htmlFor="profileNameInput">Display name *</label>
                <input
                  type="text"
                  id="profileNameInput"
                  placeholder="Enter your name"
                  autoComplete="name"
                  value={profileNameInput}
                  onChange={(e) => { setProfileNameInput(e.target.value); if (e.target.value.trim()) setProfileNameError(false); }}
                />
                <p className={`ferr${profileNameError ? ' show' : ''}`}>Display name is required.</p>
              </div>
              <div className="field" style={{ marginTop: 14 }}>
                <label>Profile photo</label>
                <input
                  type="file"
                  ref={photoInputRef}
                  accept="image/jpeg,image/png,image/webp"
                  style={{ display: 'none' }}
                  onChange={(e) => handlePhotoFile(e.target.files?.[0])}
                />
                <div className="profile-photo-actions">
                  <button type="button" className="btn" style={{ minHeight: 48 }} onClick={() => photoInputRef.current?.click()}>
                    {pendingPhoto ? 'Change photo' : 'Upload photo'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet"
                    style={{ minHeight: 48 }}
                    onClick={() => { setPendingPhoto(''); if (photoInputRef.current) photoInputRef.current.value = ''; setProfilePhotoError(''); }}
                  >
                    Remove photo
                  </button>
                </div>
                <p className="hint" style={{ marginTop: 6 }}>
                  Choose a photo from your device — JPG, PNG or WebP. It stays on this device in this prototype.
                </p>
                <p className={`ferr${profilePhotoError ? ' show' : ''}`}>{profilePhotoError}</p>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 18, flexWrap: 'wrap' }}>
                <button type="submit" className="btn btn-primary" style={{ flex: 1, minHeight: 52 }}>Save changes</button>
                <button type="button" className="btn" style={{ flex: 1, minHeight: 52 }} onClick={() => setProfileModalOpen(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
