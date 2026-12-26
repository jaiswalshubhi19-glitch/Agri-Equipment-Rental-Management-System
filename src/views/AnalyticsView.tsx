import { useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Download, FileText, CheckSquare, Square, Fuel, Share2 } from 'lucide-react';
import { apiRequest, getAuthHeaders } from '../lib/api.ts';
import { formatINR, getLocalDateString, round2 } from '../shared/business.ts';
import type { DatabaseState, Language, SubsidyClaim } from '../shared/types.ts';
import { tr } from '../lib/i18n.ts';

type AnalyticsPeriod = 'today' | 'week' | 'season';

export function AnalyticsView({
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
  const [period, setPeriod] = useState<AnalyticsPeriod>('season');
  const [brief, setBrief] = useState<string>('');
  const [briefLoading, setBriefLoading] = useState(false);

  const todayKey = getLocalDateString();
  const weekCutoffMs = Date.now() - 7 * 86400000;
  const isInPeriod = (isoOrDate?: string): boolean => {
    if (period === 'season' || !isoOrDate) return period === 'season';
    const parsed = new Date(isoOrDate);
    if (Number.isNaN(parsed.getTime())) return false;
    if (period === 'today') {
      return getLocalDateString(parsed) === todayKey;
    }
    return parsed.getTime() >= weekCutoffMs;
  };

  const capacityHrs = period === 'today' ? 8 : period === 'week' ? 48 : 160;
  const lockedBookingIds = new Set(db.job_cards.map((j) => j.booking_id));

  // Per-machine economics & utilization across ALL machines (revenue, cost, hours worked, busy vs idle)
  const machineRows = db.machines.map((m) => {
    const periodJcs = db.job_cards.filter((j) => j.machine_id === m.id && isInPeriod(j.created_at));
    const jcRevenue = periodJcs.reduce((s, j) => s + j.computed_amount, 0);
    const jcHours = periodJcs.reduce(
      (s, j) => s + Math.max(0, j.end_hour_meter - j.start_hour_meter),
      0
    );

    const periodBookings = db.bookings.filter(
      (b) =>
        b.machine_id === m.id &&
        b.status !== 'cancelled' &&
        !lockedBookingIds.has(b.id) &&
        isInPeriod(b.start_time || b.created_at)
    );
    const bkRevenue = periodBookings.reduce((s, b) => s + b.estimate_units * b.rate_applied, 0);
    const bkHours = periodBookings.reduce((s, b) => {
      if (b.start_time && b.end_time) {
        const diff = (new Date(b.end_time).getTime() - new Date(b.start_time).getTime()) / 3600000;
        if (diff > 0) return s + diff;
      }
      return s + (b.service_type === 'rotavator' ? b.estimate_units : b.estimate_units * 0.5);
    }, 0);

    const dieselCost = db.diesel_logs
      .filter((d) => d.machine_id === m.id && isInPeriod(d.timestamp))
      .reduce((s, d) => s + d.amount, 0);
    const serviceCost = db.service_logs
      .filter((l) => l.machine_id === m.id && isInPeriod(l.service_date))
      .reduce((s, l) => s + l.cost, 0);
    const repairCost = db.breakdowns
      .filter((bd) => bd.machine_id === m.id && bd.status === 'resolved' && isInPeriod(bd.resolved_at || bd.created_at))
      .reduce((s, bd) => s + bd.repair_cost, 0);

    const emiShare = period === 'season' ? m.monthly_emi || 0 : 0;
    const revenue = Math.round(jcRevenue + bkRevenue);
    const runningCost = Math.round(dieselCost + serviceCost + repairCost + emiShare);
    const hoursWorked = round2(jcHours + bkHours);
    const jobsCount = periodJcs.length + periodBookings.length;
    const utilizationPct = Math.min(100, Math.round((hoursWorked / capacityHrs) * 100));

    return {
      id: m.id,
      code: m.code,
      name: m.name,
      status: m.status,
      revenue,
      runningCost,
      net: revenue - runningCost,
      hoursWorked,
      jobsCount,
      utilizationPct,
      idle: jobsCount === 0 && hoursWorked === 0,
    };
  });

  const chartMachines = machineRows.filter((r) => r.revenue > 0 || r.runningCost > 0);
  const busyMachineCount = machineRows.filter((r) => !r.idle).length;
  const idleMachines = machineRows.filter((r) => r.idle);

  // Village dues ageing
  const villageDues = db.villages
    .map((v) => {
      const dues = db.invoices
        .filter((inv) => {
          const farmer = db.farmers.find((f) => f.id === inv.farmer_id);
          return farmer?.village_id === v.id;
        })
        .reduce((s, inv) => s + inv.balance, 0);
      return { village: lang === 'hi' ? v.name_hi : v.name, dues };
    })
    .filter((x) => x.dues > 0)
    .sort((a, b) => b.dues - a.dues);

  const handleToggleChecklist = async (claim: SubsidyClaim, idx: number) => {
    const nextList = claim.docs_checklist.map((item, i) =>
      i === idx ? { ...item, done: !item.done } : item
    );
    try {
      await apiRequest(`/api/subsidies/${claim.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ docs_checklist: nextList }),
      });
      await onRefresh();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update checklist');
    }
  };

  const handleUpdateSubsidyStage = async (claim: SubsidyClaim, stage: SubsidyClaim['stage']) => {
    try {
      await apiRequest(`/api/subsidies/${claim.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          stage,
          ...(stage === 'disbursed' ? { received_amount: claim.claim_amount } : {}),
        }),
      });
      await onRefresh();
      notify('ok', tr(lang, 'Subsidy claim stage updated.', 'सब्सिडी चरण अपडेट हुआ।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update subsidy stage');
    }
  };

  const handleToggleEmi = async (id: string) => {
    try {
      await apiRequest(`/api/emis/${id}/pay`, { method: 'PATCH' });
      await onRefresh();
      notify('ok', tr(lang, 'EMI payment status updated.', 'EMI भुगतान स्थिति अपडेट हुई।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update EMI status');
    }
  };

  const handleGenerateBrief = async () => {
    setBriefLoading(true);
    try {
      const res = await apiRequest<{ brief: string }>('/api/ai/morning-brief', {
        method: 'POST',
        body: JSON.stringify({ language: lang }),
      });
      setBrief(res.brief);
      notify('ok', tr(lang, 'Morning WhatsApp brief generated with Gemini.', 'दैनिक ब्रीफ तैयार हो गया।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to generate AI brief');
    } finally {
      setBriefLoading(false);
    }
  };

  const totalRevenue = machineRows.reduce((s, r) => s + r.revenue, 0);
  const totalRunningCost = machineRows.reduce((s, r) => s + r.runningCost, 0);
  const totalVillageDues = villageDues.reduce((s, v) => s + v.dues, 0);
  const totalUnpaidEmi = db.loan_emis.filter((e) => !e.paid).reduce((s, e) => s + e.amount, 0);
  const totalSubsidyPending = db.subsidy_claims.reduce((s, c) => s + (c.claim_amount - c.received_amount), 0);

  const periodLabel =
    period === 'today'
      ? tr(lang, 'Today', 'आज')
      : period === 'week'
      ? tr(lang, 'This Week', 'इस सप्ताह')
      : tr(lang, 'This Season', 'इस सीज़न');

  const handleShareNumbers = async () => {
    const topEarner = [...machineRows].sort((a, b) => b.revenue - a.revenue)[0];
    const duesList = villageDues.slice(0, 4).map((v) => `${v.village}: ${formatINR(v.dues)}`).join(', ');
    const lines = [
      `${db.settings.business_name} — ${periodLabel}`,
      `• ${tr(lang, 'Income', 'कुल आय')}: ${formatINR(totalRevenue)} | ${tr(lang, 'Cost', 'खर्च')}: ${formatINR(totalRunningCost)}`,
      `• ${tr(lang, 'Fleet Busy', 'सक्रिय मशीनें')}: ${busyMachineCount}/${machineRows.length} (${idleMachines.length} ${tr(lang, 'idle', 'खाली')})`,
      topEarner ? `• ${tr(lang, 'Top Machine', 'शीर्ष मशीन')}: ${topEarner.code} (${formatINR(topEarner.revenue)})` : '',
      `• ${tr(lang, 'Village Dues', 'गाँव अनुसार बकाया')}: ${formatINR(totalVillageDues)}${duesList ? ` (${duesList})` : ''}`,
      `• ${tr(lang, 'Pending 40% Subsidy', 'लंबित 40% सब्सिडी')}: ${formatINR(totalSubsidyPending)} | ${tr(lang, 'Upcoming EMIs', 'आगामी EMI')}: ${formatINR(totalUnpaidEmi)}`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: `${db.settings.business_name} (${periodLabel})`, text: lines });
        return;
      }
      await navigator.clipboard.writeText(lines);
      notify('ok', tr(lang, 'Business numbers copied to clipboard — ready to share.', 'व्यवसाय रिपोर्ट कॉपी हो गई — अब साझा करें।'));
    } catch {
      notify('ok', lines);
    }
  };

  const downloadCsv = async (url: string, filename: string) => {
    try {
      const res = await fetch(url, { headers: getAuthHeaders() });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to export CSV');
    }
  };

  return (
    <div className="view-enter space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 hairline-b">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold">
            {tr(lang, 'Owner Analytics, Subsidy & EMI Calendar', 'मालिक डैशबोर्ड, सब्सिडी व EMI')}
          </h1>
          <p className="text-sm text-[var(--ink-secondary)] mt-1">
            {tr(
              lang,
              'Profit, machine utilization (busy vs idle), village dues ageing, 40% subsidy claims, and loan EMIs.',
              'कमाई, मशीन उपयोग (व्यस्त व खाली), गाँव अनुसार बकाया, 40% सब्सिडी और लोन EMI एक जगह।'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[var(--bg-subtle)] rounded-lg">
            {(
              [
                { id: 'today', en: 'Today', hi: 'आज' },
                { id: 'week', en: 'This Week', hi: 'इस सप्ताह' },
                { id: 'season', en: 'This Season', hi: 'इस सीज़न' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-all ${
                  period === opt.id
                    ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {lang === 'hi' ? opt.hi : opt.en}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleShareNumbers}
            className="btn-secondary"
          >
            <Share2 className="w-3.5 h-3.5" />
            {tr(lang, 'Share Numbers', 'रिपोर्ट साझा करें')}
          </button>
          <button
            type="button"
            onClick={() => downloadCsv('/api/export/khata.csv', 'dharti-khata-dues.csv')}
            className="btn-secondary"
          >
            <Download className="w-3.5 h-3.5" />
            {tr(lang, 'Export Khata CSV', 'खाता CSV')}
          </button>
          <button
            type="button"
            onClick={() => downloadCsv('/api/export/bookings.csv', 'dharti-bookings.csv')}
            className="btn-secondary"
          >
            <Download className="w-3.5 h-3.5" />
            {tr(lang, 'Export Bookings CSV', 'बुकिंग CSV')}
          </button>
          <button onClick={handleGenerateBrief} disabled={briefLoading} className="btn-primary">
            <FileText className="w-3.5 h-3.5" />
            {briefLoading ? tr(lang, 'Generating…', 'बन रहा है…') : tr(lang, 'Morning Brief', 'दैनिक ब्रीफ')}
          </button>
        </div>
      </div>

      {brief && (
        <section className="surface-card p-5 bg-[var(--accent-forest-soft)] space-y-2">
          <div className="text-xs font-semibold text-[var(--accent-forest)]">
            {tr(lang, "Owner's Daily WhatsApp Brief (Gemini)", 'मालिक का दैनिक व्हाट्सएप ब्रीफ')}
          </div>
          <p className="text-sm text-[var(--ink-primary)] whitespace-pre-line leading-relaxed">{brief}</p>
        </section>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 pb-5 hairline-b">
        <div>
          <p className="text-xs text-[var(--ink-muted)]">
            {tr(lang, `Income (${periodLabel})`, `आय (${periodLabel})`)}
          </p>
          <p className="font-mono-num text-2xl font-semibold mt-1">{formatINR(totalRevenue)}</p>
          <p className="text-[11px] font-mono-num text-[var(--ink-muted)] mt-0.5">
            {tr(lang, 'Running cost:', 'खर्च:')} {formatINR(totalRunningCost)}
          </p>
        </div>
        <div>
          <p className="text-xs text-[var(--ink-muted)]">
            {tr(lang, `Fleet Busy (${periodLabel})`, `सक्रिय मशीनें (${periodLabel})`)}
          </p>
          <p className="font-mono-num text-2xl font-semibold mt-1">
            {busyMachineCount} / {machineRows.length}
          </p>
          <p className="text-[11px] text-[var(--ink-muted)] mt-0.5">
            {idleMachines.length} {tr(lang, 'idle in period', 'खाली')}
          </p>
        </div>
        <div>
          <p className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Pending 40% Subsidy', 'लंबित 40% सब्सिडी')}</p>
          <p className="font-mono-num text-2xl font-semibold text-[var(--accent-forest)] mt-1">{formatINR(totalSubsidyPending)}</p>
        </div>
        <div>
          <p className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Upcoming Unpaid EMIs', 'आगामी लोन EMI')}</p>
          <p className="font-mono-num text-2xl font-semibold text-[var(--state-warn)] mt-1">{formatINR(totalUnpaidEmi)}</p>
        </div>
      </div>

      {/* Charts Split */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="surface-card p-5 space-y-3">
          <h2 className="font-display text-lg font-semibold">
            {tr(lang, `Income vs Cost per Machine (${periodLabel})`, `मशीन अनुसार आय बनाम खर्च (${periodLabel})`)}
          </h2>
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartMachines.length > 0 ? chartMachines : machineRows.slice(0, 6)} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line-hairline)" vertical={false} />
                <XAxis dataKey="code" tick={{ fontSize: 11, fill: 'var(--ink-secondary)' }} stroke="var(--line-hairline)" />
                <YAxis tick={{ fontSize: 11, fill: 'var(--ink-secondary)' }} stroke="var(--line-hairline)" />
                <Tooltip
                  formatter={(v) => formatINR(Number(v))}
                  contentStyle={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--line-strong)',
                    borderRadius: '10px',
                    color: 'var(--ink-primary)',
                  }}
                  labelStyle={{ color: 'var(--ink-primary)', fontWeight: 600 }}
                  itemStyle={{ color: 'var(--ink-secondary)' }}
                  cursor={{ fill: 'var(--bg-subtle)' }}
                />
                <Bar dataKey="revenue" name="Income" fill="var(--accent-forest)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="runningCost" name="Cost + EMI" fill="var(--state-warn)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="surface-card p-5 space-y-3">
          <h2 className="font-display text-lg font-semibold">
            {tr(lang, 'Khata Dues Ageing by Village', 'गाँव अनुसार बकाया राशि')}
          </h2>
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={villageDues} layout="vertical" margin={{ top: 8, right: 20, left: 20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line-hairline)" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: 'var(--ink-secondary)' }} stroke="var(--line-hairline)" />
                <YAxis dataKey="village" type="category" width={85} tick={{ fontSize: 11, fill: 'var(--ink-primary)' }} stroke="var(--line-hairline)" />
                <Tooltip
                  formatter={(v) => formatINR(Number(v))}
                  contentStyle={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--line-strong)',
                    borderRadius: '10px',
                    color: 'var(--ink-primary)',
                  }}
                  labelStyle={{ color: 'var(--ink-primary)', fontWeight: 600 }}
                  itemStyle={{ color: 'var(--ink-secondary)' }}
                  cursor={{ fill: 'var(--bg-subtle)' }}
                />
                <Bar dataKey="dues" name="Due Balance" fill="var(--state-crit)" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* All-Fleet Profitability & Utilization Table (Busy vs Idle) */}
      <section className="surface-card overflow-hidden">
        <div className="px-5 py-3.5 hairline-b bg-[var(--bg-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-[var(--ink-secondary)]">
            {tr(
              lang,
              `Machine Profitability & Utilization (${periodLabel}) — All ${machineRows.length} Machines`,
              `सभी ${machineRows.length} मशीनों का लाभ व उपयोग (${periodLabel})`
            )}
          </span>
          <span className="text-[var(--ink-muted)] font-mono-num">
            {busyMachineCount} {tr(lang, 'active', 'व्यस्त')} · {idleMachines.length} {tr(lang, 'idle', 'खाली')}
          </span>
        </div>
        <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-[var(--bg-surface)] z-10">
              <tr className="hairline-b text-left text-xs text-[var(--ink-muted)]">
                <th className="py-2.5 px-5">{tr(lang, 'Machine', 'मशीन')}</th>
                <th className="py-2.5 px-3 text-right">{tr(lang, 'Jobs / Hrs', 'कार्य / घंटे')}</th>
                <th className="py-2.5 px-3 text-right">{tr(lang, 'Busy %', 'उपयोग %')}</th>
                <th className="py-2.5 px-3 text-right">{tr(lang, 'Income', 'आय')}</th>
                <th className="py-2.5 px-3 text-right">{tr(lang, 'Cost', 'खर्च')}</th>
                <th className="py-2.5 px-3 text-right">{tr(lang, 'Net', 'शुद्ध लाभ')}</th>
                <th className="py-2.5 px-5 text-right">{tr(lang, 'Status', 'स्थिति')}</th>
              </tr>
            </thead>
            <tbody>
              {machineRows.map((r) => (
                <tr key={r.id} className="hairline-b last:border-b-0">
                  <td className="py-2.5 px-5">
                    <div className="font-mono-num text-xs font-semibold">{r.code}</div>
                    <div className="text-xs text-[var(--ink-secondary)]">{r.name}</div>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-xs whitespace-nowrap">
                    {r.jobsCount} · {r.hoursWorked} hr
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-xs">{r.utilizationPct}%</td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-xs">{formatINR(r.revenue)}</td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-xs text-[var(--ink-secondary)]">{formatINR(r.runningCost)}</td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono-num text-xs font-semibold ${
                      r.net >= 0 ? 'text-[var(--state-ok)]' : 'text-[var(--state-crit)]'
                    }`}
                  >
                    {formatINR(r.net)}
                  </td>
                  <td className="py-2.5 px-5 text-right">
                    <span
                      className={`status-pill text-[11px] ${
                        r.status === 'breakdown'
                          ? 'status-pill-crit'
                          : r.idle
                          ? 'status-pill-warn'
                          : 'status-pill-ok'
                      }`}
                    >
                      {r.status === 'breakdown'
                        ? tr(lang, 'Breakdown', 'खराब')
                        : r.idle
                        ? tr(lang, 'Idle', 'खाली')
                        : tr(lang, 'Busy', 'सक्रिय')}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Diesel Anomaly Alerts */}
      <section className="surface-card overflow-hidden">
        <div className="px-5 py-3.5 hairline-b bg-[var(--bg-subtle)] flex items-center gap-2 text-xs font-medium text-[var(--ink-secondary)]">
          <Fuel className="w-4 h-4 text-[var(--state-crit)]" />
          {tr(lang, 'Diesel Logs & Anomaly Monitor', 'डीज़ल लॉग व विसंगति निगरानी')}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="hairline-b text-left text-xs text-[var(--ink-muted)]">
                <th className="py-2.5 px-5">{tr(lang, 'Machine', 'मशीन')}</th>
                <th className="py-2.5 px-3">{tr(lang, 'Filled By', 'कर्मचारी')}</th>
                <th className="py-2.5 px-3 text-right">{tr(lang, 'Litres / Expected', 'लीटर / मानक')}</th>
                <th className="py-2.5 px-3 text-right">{tr(lang, 'Amount', 'राशि')}</th>
                <th className="py-2.5 px-5 text-right">{tr(lang, 'Check', 'स्थिति')}</th>
              </tr>
            </thead>
            <tbody>
              {db.diesel_logs.map((d) => {
                const m = db.machines.find((x) => x.id === d.machine_id);
                return (
                  <tr key={d.id} className="hairline-b last:border-b-0">
                    <td className="py-2.5 px-5 font-mono-num text-xs font-semibold">{m?.code || d.machine_id}</td>
                    <td className="py-2.5 px-3 text-xs">{d.filled_by}</td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-xs">
                      {d.litres} L {d.norm_expected_litres ? `/ ${d.norm_expected_litres} L` : ''}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-xs">{formatINR(d.amount)}</td>
                    <td className={`py-2.5 px-5 text-right text-xs font-medium ${d.anomaly ? 'text-[var(--state-crit)]' : 'text-[var(--state-ok)]'}`}>
                      {d.anomaly ? `Anomaly +${d.anomaly_pct}%` : 'Normal'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Subsidy Claims + Loan EMI Calendar */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="surface-card p-5 space-y-4">
          <h2 className="font-display text-lg font-semibold hairline-b pb-2.5">
            {tr(lang, '40% Harvester Subsidy Tracker', '40% हार्वेस्टर सब्सिडी ट्रैकर')}
          </h2>
          <div className="space-y-5">
            {db.subsidy_claims.map((claim) => {
              const m = db.machines.find((x) => x.id === claim.machine_id);
              return (
                <div key={claim.id} className="space-y-2 pb-4 hairline-b last:border-b-0 last:pb-0">
                  <div className="flex flex-wrap items-start justify-between gap-2 text-sm">
                    <div>
                      <div className="font-semibold">{m?.code} · {claim.scheme_name}</div>
                      <div className="text-xs font-mono-num text-[var(--ink-muted)] mt-0.5">{claim.reference_no}</div>
                      <select
                        aria-label={`Subsidy stage for ${claim.reference_no}`}
                        className="field-input w-auto text-xs py-1 mt-1.5"
                        value={claim.stage}
                        onChange={(e) => handleUpdateSubsidyStage(claim, e.target.value as SubsidyClaim['stage'])}
                      >
                        <option value="documents_pending">documents_pending</option>
                        <option value="submitted">submitted</option>
                        <option value="field_inspection">field_inspection</option>
                        <option value="approved">approved</option>
                        <option value="disbursed">disbursed</option>
                      </select>
                    </div>
                    <div className="text-right font-mono-num">
                      <div className="font-semibold">{formatINR(claim.claim_amount)}</div>
                      <div className="text-xs text-[var(--state-ok)]">Received {formatINR(claim.received_amount)}</div>
                    </div>
                  </div>
                  <div className="space-y-1">
                    {claim.docs_checklist.map((doc, idx) => (
                      <button
                        key={doc.label}
                        onClick={() => handleToggleChecklist(claim, idx)}
                        className="flex items-center gap-2 text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
                      >
                        {doc.done ? <CheckSquare className="w-3.5 h-3.5 text-[var(--state-ok)]" /> : <Square className="w-3.5 h-3.5 text-[var(--ink-muted)]" />}
                        <span className={doc.done ? 'line-through opacity-75' : ''}>{doc.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="surface-card overflow-hidden">
          <div className="px-5 py-3.5 hairline-b bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-secondary)]">
            {tr(lang, 'Equipment Loan EMI Calendar', 'मशीन लोन EMI कैलेंडर')}
          </div>
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <tbody>
              {db.loan_emis.map((emi) => {
                const m = db.machines.find((x) => x.id === emi.machine_id);
                return (
                  <tr key={emi.id} className="hairline-b last:border-b-0">
                    <td className="py-3 px-5">
                      <div className="font-medium text-xs">{m?.code} · {emi.lender}</div>
                      <div className="text-[11px] font-mono-num text-[var(--ink-muted)]">Due {emi.due_date}</div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-xs font-semibold">{formatINR(emi.amount)}</td>
                    <td className="py-3 px-5 text-right">
                      <button
                        onClick={() => handleToggleEmi(emi.id)}
                        className={`text-xs font-medium cursor-pointer hover:underline ${emi.paid ? 'text-[var(--state-ok)]' : 'text-[var(--state-warn)]'}`}
                      >
                        {emi.paid ? 'Paid' : 'Mark Paid'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </section>
      </div>
    </div>
  );
}
