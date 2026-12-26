import { useState } from 'react';
import { Upload, UserPlus, Search, MapPin } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useDebouncedValue } from '../lib/hooks.ts';
import { EmptyState } from '../components/EmptyState.tsx';
import { convertToAcres, formatINR } from '../shared/business.ts';
import type { DatabaseState, Language } from '../shared/types.ts';
import { tr } from '../lib/i18n.ts';

export function FarmersView({
  db,
  lang,
  onRefresh,
  notify,
}: {
  db: DatabaseState;
  lang: Language;
  onRefresh: () => Promise<void>;
  notify: (tone: 'ok' | 'error', text: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [villageId, setVillageId] = useState(db.villages[0]?.id || '');
  const [fieldName, setFieldName] = useState('Main Plot');
  const [areaVal, setAreaVal] = useState(10);
  const [areaUnit, setAreaUnit] = useState<'bigha' | 'acre'>('bigha');

  // Add second/additional field plot for existing farmer
  const [extraFarmerId, setExtraFarmerId] = useState(db.farmers[0]?.id || '');
  const [extraFieldName, setExtraFieldName] = useState('');
  const [extraAreaVal, setExtraAreaVal] = useState(6);
  const [extraAreaUnit, setExtraAreaUnit] = useState<'bigha' | 'acre'>('bigha');

  const [csvText, setCsvText] = useState(
    'Name,Phone,Village,Area,Unit,OpeningDue\nVijay Patidar,5550100301,Sanwer,10,bigha,3500\nDeepak Verma,5550100302,Depalpur,6,acre,0'
  );

  const village = db.villages.find((v) => v.id === villageId);
  const factor =
    db.bigha_factors.find((b) => b.district === (village?.district || 'Indore'))?.acres_per_bigha ?? 0.625;

  const debouncedSearch = useDebouncedValue(search, 180);
  const query = debouncedSearch.trim().toLowerCase();
  const filtered = db.farmers.filter(
    (f) =>
      !query ||
      f.name.toLowerCase().includes(query) ||
      f.phone.includes(query)
  );
  const phoneDigits = phone.replace(/\D/g, '');
  const phoneInvalid = phone.length > 0 && phoneDigits.length !== 10;

  const getBalance = (farmerId: string) =>
    db.ledger_entries
      .filter((e) => e.farmer_id === farmerId)
      .reduce((acc, e) => acc + (e.type === 'debit' ? e.amount : -e.amount), 0);

  const handleCreateFarmer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phoneDigits.length !== 10) {
      notify('error', tr(lang, 'Please enter a valid 10-digit phone number.', 'कृपया 10 अंकों का सही फोन नंबर दर्ज करें।'));
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/api/farmers', {
        method: 'POST',
        body: JSON.stringify({
          name,
          phone,
          village_id: villageId,
          field: { name: fieldName, value: areaVal, unit: areaUnit, district: village?.district || 'Indore' },
        }),
      });
      setName('');
      setPhone('');
      await onRefresh();
      notify('ok', tr(lang, 'Farmer saved with canonical acre field profile.', 'किसान व एकड़ माप सुरक्षित दर्ज हुआ।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const handleAddField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extraFarmerId || extraAreaVal <= 0) return;
    const ownerFarmer = db.farmers.find((f) => f.id === extraFarmerId);
    const ownerVillage = db.villages.find((v) => v.id === ownerFarmer?.village_id);
    setBusy(true);
    try {
      await apiRequest('/api/fields', {
        method: 'POST',
        body: JSON.stringify({
          farmer_id: extraFarmerId,
          village_id: ownerFarmer?.village_id,
          name: extraFieldName.trim() || 'Additional Plot',
          value: extraAreaVal,
          unit: extraAreaUnit,
          district: ownerVillage?.district || 'Indore',
        }),
      });
      setExtraFieldName('');
      await onRefresh();
      notify('ok', tr(lang, 'Field plot added & saved in acres.', 'नया खेत एकड़ में सेव हो गया।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to add field');
    } finally {
      setBusy(false);
    }
  };

  const handleCsvImport = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{ imported: number; errors: string[] }>('/api/import/farmers-csv', {
        method: 'POST',
        body: JSON.stringify({ csv: csvText }),
      });
      await onRefresh();
      notify(
        res.errors.length > 0 ? 'error' : 'ok',
        `Imported ${res.imported} farmer(s)${res.errors.length ? ` · ${res.errors.length} error(s)` : ''}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'CSV import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="view-enter space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 hairline-b">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold">
            {tr(lang, 'Farmers, Fields & CSV Import', 'किसान, खेत व CSV आयात')}
          </h1>
          <p className="text-sm text-[var(--ink-secondary)] mt-1">
            {tr(
              lang,
              'Every field is converted using its district bigha factor and saved ONCE in acres so returning farmers never dispute area.',
              'ज़िला बीघा मानक से हर खेत केवल एक बार एकड़ में सुरक्षित होता है।'
            )}
          </p>
        </div>
        <input
          placeholder={tr(lang, 'Search name or phone…', 'नाम या फोन खोजें…')}
          className="field-input sm:w-64 text-sm"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <section className="xl:col-span-2 surface-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="hairline-b text-left text-xs font-medium text-[var(--ink-muted)] bg-[var(--bg-subtle)]">
                  <th className="py-2.5 px-5">{tr(lang, 'Farmer', 'किसान')}</th>
                  <th className="py-2.5 px-3">{tr(lang, 'Village / Group', 'गाँव / समूह')}</th>
                  <th className="py-2.5 px-3 text-right">{tr(lang, 'Saved Acres', 'सुरक्षित एकड़')}</th>
                  <th className="py-2.5 px-3 text-right">{tr(lang, 'Trust', 'विश्वास')}</th>
                  <th className="py-2.5 px-5 text-right">{tr(lang, 'Khata Balance', 'बकाया खाता')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((f) => {
                  const v = db.villages.find((x) => x.id === f.village_id);
                  const grp = db.farmer_groups.find((g) => g.id === f.group_id);
                  const flds = db.fields.filter((fl) => fl.farmer_id === f.id);
                  const totalAcres = flds.reduce((s, fl) => s + fl.area_acres, 0);
                  const bal = getBalance(f.id);
                  return (
                    <tr key={f.id} className="hairline-b last:border-b-0 hover:bg-[var(--bg-subtle)]">
                      <td className="py-3 px-5">
                        <div className="font-medium">{f.name}</div>
                        <div className="text-xs font-mono-num text-[var(--ink-muted)]">{f.phone}</div>
                      </td>
                      <td className="py-3 px-3 text-xs">
                        <div>{lang === 'hi' ? v?.name_hi || v?.name : v?.name}</div>
                        {grp && <div className="text-[var(--ink-muted)]">{grp.name}</div>}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-xs">
                        <div>{totalAcres.toFixed(2)} ac</div>
                        {flds[0] && (
                          <div className="text-[var(--ink-muted)]">
                            ({flds[0].original_value} {flds[0].original_unit})
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-xs">{f.trust_score}/100</td>
                      <td className={`py-3 px-5 text-right font-mono-num text-xs font-semibold ${bal > 0 ? 'text-[var(--state-warn)]' : 'text-[var(--state-ok)]'}`}>
                        {formatINR(bal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filtered.length === 0 && (
              <EmptyState
                icon={Search}
                title={tr(lang, 'No matching farmers', 'कोई किसान नहीं मिला')}
                description={tr(lang, 'Try another name or phone number, or add a new farmer.', 'दूसरा नाम या फोन नंबर खोजें, या नया किसान जोड़ें।')}
                action={
                  search ? (
                    <button type="button" onClick={() => setSearch('')} className="btn-secondary text-xs py-1 px-3">
                      {tr(lang, 'Clear Search', 'खोज साफ करें')}
                    </button>
                  ) : undefined
                }
              />
            )}
          </div>
        </section>

        <div className="space-y-6">
          <form onSubmit={handleCreateFarmer} className="surface-card p-5 space-y-3">
            <h2 className="font-display text-lg font-semibold flex items-center gap-2 hairline-b pb-2">
              <UserPlus className="w-4 h-4 text-[var(--accent-forest)]" />
              {tr(lang, 'Add Farmer & Field', 'नया किसान व खेत')}
            </h2>
            <input required placeholder="Farmer name" className="field-input" value={name} onChange={(e) => setName(e.target.value)} />
            <div>
              <input
                required
                placeholder="Phone (10 digits)"
                className={`field-input font-mono-num ${phoneInvalid ? 'border-[var(--state-crit)]' : ''}`}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
              {phoneInvalid && (
                <p className="text-[11px] text-[var(--state-crit)] mt-1">
                  {tr(lang, `${phoneDigits.length}/10 digits entered`, `${phoneDigits.length}/10 अंक दर्ज`)}
                </p>
              )}
            </div>
            <select className="field-input" value={villageId} onChange={(e) => setVillageId(e.target.value)}>
              {db.villages.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.district})</option>)}
            </select>
            <input placeholder="Field name" className="field-input" value={fieldName} onChange={(e) => setFieldName(e.target.value)} />
            <div className="grid grid-cols-2 gap-2">
              <input type="number" step="0.5" min="0.5" className="field-input font-mono-num" value={areaVal} onChange={(e) => setAreaVal(Number(e.target.value))} />
              <select className="field-input" value={areaUnit} onChange={(e) => setAreaUnit(e.target.value as 'bigha' | 'acre')}>
                <option value="bigha">Bigha ({factor})</option>
                <option value="acre">Acres</option>
              </select>
            </div>
            <p className="text-xs font-mono-num text-[var(--ink-secondary)]">
              Saved once as: <strong>{convertToAcres(areaVal, areaUnit, factor)} acres</strong>
            </p>
            <button type="submit" disabled={busy} className="btn-primary w-full">
              {tr(lang, 'Save Farmer', 'किसान सेव करें')}
            </button>
          </form>

          <form onSubmit={handleAddField} className="surface-card p-5 space-y-3">
            <h2 className="font-display text-base font-semibold flex items-center gap-2 hairline-b pb-2">
              <MapPin className="w-4 h-4 text-[var(--accent-forest)]" />
              {tr(lang, 'Add Plot to Existing Farmer', 'मौजूदा किसान में खेत जोड़ें')}
            </h2>
            <select className="field-input text-xs" value={extraFarmerId} onChange={(e) => setExtraFarmerId(e.target.value)}>
              {db.farmers.map((f) => (
                <option key={f.id} value={f.id}>{f.name} ({f.phone})</option>
              ))}
            </select>
            <input
              required
              placeholder={tr(lang, 'Plot name (e.g., East Canal Plot)', 'खेत का नाम')}
              className="field-input text-xs"
              value={extraFieldName}
              onChange={(e) => setExtraFieldName(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-2">
              <input type="number" step="0.5" min="0.5" className="field-input text-xs font-mono-num" value={extraAreaVal} onChange={(e) => setExtraAreaVal(Number(e.target.value))} />
              <select className="field-input text-xs" value={extraAreaUnit} onChange={(e) => setExtraAreaUnit(e.target.value as 'bigha' | 'acre')}>
                <option value="bigha">Bigha</option>
                <option value="acre">Acres</option>
              </select>
            </div>
            <button type="submit" disabled={busy} className="btn-secondary w-full text-xs">
              {tr(lang, 'Save Additional Field', 'खेत जोड़ें')}
            </button>
          </form>

          <div className="surface-card p-5 space-y-3">
            <h2 className="font-display text-base font-semibold flex items-center gap-2 hairline-b pb-2">
              <Upload className="w-4 h-4 text-[var(--accent-forest)]" />
              {tr(lang, 'Bulk CSV Import', 'CSV द्वारा डेटा आयात')}
            </h2>
            <textarea className="field-input font-mono-num text-[11px] min-h-[100px]" value={csvText} onChange={(e) => setCsvText(e.target.value)} />
            <button onClick={handleCsvImport} disabled={busy} className="btn-secondary w-full text-xs">
              {tr(lang, 'Import CSV Rows', 'CSV आयात करें')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
