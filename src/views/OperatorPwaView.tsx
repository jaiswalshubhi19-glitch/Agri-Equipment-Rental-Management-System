import { useEffect, useRef, useState } from 'react';
import {
  Clock,
  Camera,
  CheckCircle2,
  Fuel,
  AlertTriangle,
  Wifi,
  WifiOff,
  RefreshCw,
  Send,
  MapPin,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  computeJobBill,
  computePolygonAcres,
  formatINR,
  SERVICE_META,
} from '../shared/business.ts';
import {
  enqueueOfflineItem,
  flushOfflineQueue,
  listOfflineItems,
  type OfflineQueueItem,
} from '../lib/offlineDb.ts';
import type { DatabaseState, GpsPoint, Language } from '../shared/types.ts';
import { tr } from '../lib/i18n.ts';

export function OperatorPwaView({
  db,
  lang,
  onRefresh,
  notify,
  lockedOperatorId,
}: {
  db: DatabaseState;
  lang: Language;
  onRefresh: () => Promise<void>;
  notify: (tone: 'ok' | 'error', text: string) => void;
  lockedOperatorId?: string;
}) {
  const [pickedOperatorId, setPickedOperatorId] = useState(lockedOperatorId || db.operators[0]?.id || '');
  const operatorId = lockedOperatorId || pickedOperatorId;
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [queueItems, setQueueItems] = useState<OfflineQueueItem[]>([]);
  const [busy, setBusy] = useState(false);

  const todaysJobs = db.bookings.filter((b) => b.status !== 'done' && b.status !== 'cancelled');
  const [selectedBookingId, setSelectedBookingId] = useState(todaysJobs[0]?.id || '');
  const selectedBooking = todaysJobs.find((b) => b.id === selectedBookingId) || todaysJobs[0];
  const selectedFarmer = db.farmers.find((f) => f.id === selectedBooking?.farmer_id);
  const selectedField = db.fields.find((f) => f.id === selectedBooking?.field_id);
  const selectedMachine = db.machines.find((m) => m.id === selectedBooking?.machine_id) || db.machines[0];

  // Job card inputs
  const [startMeter, setStartMeter] = useState(selectedMachine?.hour_meter || 1242);
  const [endMeter, setEndMeter] = useState((selectedMachine?.hour_meter || 1242) + 3.5);
  const [stuckMinutes, setStuckMinutes] = useState(30);
  const [recordedAcres, setRecordedAcres] = useState(selectedField?.area_acres || 6.0);
  const [signoffMethod, setSignoffMethod] = useState<'tap' | 'otp'>('tap');
  const [otpCode, setOtpCode] = useState('');
  const [otpHint, setOtpHint] = useState<string>('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [photoDataUrl, setPhotoDataUrl] = useState<string>('');
  const [gpsPoints, setGpsPoints] = useState<GpsPoint[]>([]);
  const [gpsBusy, setGpsBusy] = useState(false);

  // Stuck stopwatch (real elapsed seconds, never 60× fast)
  const [stuckRunning, setStuckRunning] = useState(false);
  const [stuckElapsedSec, setStuckElapsedSec] = useState(0);
  const stuckStartRef = useRef<number | null>(null);
  const stuckBaseMinRef = useRef<number>(30);

  useEffect(() => {
    if (!stuckRunning) return;
    if (stuckStartRef.current === null) {
      stuckStartRef.current = Date.now();
      stuckBaseMinRef.current = stuckMinutes;
    }
    const t = setInterval(() => {
      if (stuckStartRef.current === null) return;
      const elapsedSec = Math.floor((Date.now() - stuckStartRef.current) / 1000);
      setStuckElapsedSec(elapsedSec);
      const extraMin = Math.floor(elapsedSec / 60);
      setStuckMinutes(stuckBaseMinRef.current + extraMin);
    }, 1000);
    return () => clearInterval(t);
  }, [stuckRunning]);

  const toggleStuckTimer = () => {
    if (stuckRunning) {
      const elapsedSec = stuckStartRef.current ? Math.floor((Date.now() - stuckStartRef.current) / 1000) : stuckElapsedSec;
      const addedMin = elapsedSec >= 30 ? Math.max(1, Math.round(elapsedSec / 60)) : Math.floor(elapsedSec / 60);
      setStuckMinutes(stuckBaseMinRef.current + addedMin);
      stuckStartRef.current = null;
      setStuckElapsedSec(0);
      setStuckRunning(false);
    } else {
      stuckBaseMinRef.current = stuckMinutes;
      stuckStartRef.current = Date.now();
      setStuckElapsedSec(0);
      setStuckRunning(true);
    }
  };

  const formatMmSs = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  // Diesel form
  const [dieselLitres, setDieselLitres] = useState(16);
  const [dieselNote, setDieselNote] = useState('Morning refill');

  // Breakdown form
  const [bdOpen, setBdOpen] = useState(false);
  const [bdDesc, setBdDesc] = useState('Hydraulic hose leak / belt snap mid-field');

  useEffect(() => {
    const syncList = () => listOfflineItems().then(setQueueItems);
    syncList();
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  useEffect(() => {
    const activeBookingId = selectedBooking?.id || '';
    if (selectedMachine) {
      setStartMeter(selectedMachine.hour_meter);
      setEndMeter(Number((selectedMachine.hour_meter + 3.5).toFixed(1)));
    }
    if (selectedField) {
      setRecordedAcres(selectedField.area_acres);
    }
    setPhotoDataUrl('');
    setGpsPoints([]);
    setOtpCode('');
    setOtpHint('');
    setStuckRunning(false);
    setStuckElapsedSec(0);
    stuckStartRef.current = null;
    if (activeBookingId && activeBookingId !== selectedBookingId) {
      setSelectedBookingId(activeBookingId);
    }
  }, [selectedBooking?.id, selectedMachine?.id, selectedMachine?.hour_meter, selectedField?.area_acres]);

  const effectiveOnline = online && !simulateOffline;

  const billPreview = selectedBooking
    ? computeJobBill({
        serviceType: selectedBooking.service_type,
        startHourMeter: startMeter,
        endHourMeter: endMeter,
        idleStuckMinutes: stuckMinutes,
        recordedAcres,
        rateApplied: selectedBooking.rate_applied,
      })
    : null;

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPhotoDataUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleSendOtp = async () => {
    if (!selectedBooking) return;
    if (!effectiveOnline) {
      notify('error', tr(lang, 'Go online to send a farmer OTP, or use Tap Sign-off offline.', 'OTP भेजने हेतु ऑनलाइन आएं या टच सहमति चुनें।'));
      return;
    }
    setOtpBusy(true);
    try {
      const res = await apiRequest<{ sent: boolean; simulated?: boolean; demo_otp?: string }>('/api/jobcards/send-otp', {
        method: 'POST',
        body: JSON.stringify({ booking_id: selectedBooking.id }),
      });
      if (res.demo_otp) {
        setOtpHint(
          tr(
            lang,
            `Simulated SMS log OTP: ${res.demo_otp} (WhatsApp integration is under development — optional token in Settings)`,
            `सिमुलेटेड SMS OTP: ${res.demo_otp}`
          )
        );
      } else {
        setOtpHint(tr(lang, 'OTP sent to farmer phone (valid 10 min).', 'किसान के फ़ोन पर OTP भेजा गया (10 मिनट वैध)।'));
      }
      notify('ok', tr(lang, '4-digit farmer OTP generated and logged.', '4-अंक किसान OTP भेजा गया।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to send OTP');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleLockJob = async () => {
    if (!selectedBooking || !selectedMachine) return;
    if (signoffMethod === 'otp' && !/^\d{4}$/.test(otpCode.trim())) {
      notify('error', tr(lang, 'Please send and enter the 4-digit farmer OTP first.', 'कृपया पहले 4-अंक किसान OTP दर्ज करें।'));
      return;
    }
    const gpsVerifiedAcres = gpsPoints.length >= 3 ? computePolygonAcres(gpsPoints) : undefined;
    const idempotencyKey = `jc-${selectedBooking.id}-${Date.now()}`;
    const payload = {
      idempotency_key: idempotencyKey,
      booking_id: selectedBooking.id,
      machine_id: selectedMachine.id,
      operator_id: operatorId,
      start_hour_meter: Number(startMeter),
      end_hour_meter: Number(endMeter),
      idle_stuck_minutes: Number(stuckMinutes),
      recorded_acres: Number(recordedAcres),
      gps_polygon: gpsPoints.length >= 3 ? gpsPoints : undefined,
      gps_verified_acres: gpsVerifiedAcres,
      photo_data_url: photoDataUrl || undefined,
      farmer_signoff_method: signoffMethod,
      farmer_signoff_otp: signoffMethod === 'otp' ? otpCode.trim() : undefined,
    };

    if (!effectiveOnline) {
      await enqueueOfflineItem({
        id: idempotencyKey,
        endpoint: '/api/jobcards',
        method: 'POST',
        payload,
        createdAt: new Date().toISOString(),
        label: `Job Card · ${selectedFarmer?.name || ''} · ${billPreview ? formatINR(billPreview.amount) : ''}`,
      });
      setQueueItems(await listOfflineItems());
      notify('ok', tr(lang, 'Saved offline in IndexedDB queue. Will sync idempotently when online.', 'ऑफ़लाइन सहेजा गया। नेटवर्क आने पर सिंक होगा।'));
      return;
    }

    setBusy(true);
    try {
      const res = await apiRequest<{ invoice: { invoice_number: string }; suggested_reaper_booking?: { queue_number: number } }>(
        '/api/jobcards',
        { method: 'POST', body: JSON.stringify(payload) }
      );
      setPhotoDataUrl('');
      setOtpCode('');
      setOtpHint('');
      await onRefresh();
      notify(
        'ok',
        res.suggested_reaper_booking
          ? tr(
              lang,
              `Job locked & bill ${res.invoice.invoice_number} created (0% GST). Auto-suggested Straw Reaper #Q${res.suggested_reaper_booking.queue_number}!`,
              `कार्य लॉक, बिल ${res.invoice.invoice_number} बना (0% GST)। पराली रोकथाम हेतु स्ट्रॉ रीपर सुझाया गया!`
            )
          : tr(
              lang,
              `Job locked & zero-GST bill ${res.invoice.invoice_number} generated.`,
              `कार्य लॉक व बिना GST बिल ${res.invoice.invoice_number} बन गया।`
            )
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to submit job card');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncQueue = async () => {
    setBusy(true);
    try {
      const res = await flushOfflineQueue();
      setQueueItems(await listOfflineItems());
      await onRefresh();
      notify('ok', tr(lang, `Synced ${res.synced} queued item(s).`, `${res.synced} ऑफ़लाइन रिकॉर्ड सिंक हुए।`));
    } finally {
      setBusy(false);
    }
  };

  const handleLogDiesel = async () => {
    if (!selectedMachine) return;
    const matchingJc = db.job_cards.find((j) => j.machine_id === selectedMachine.id);
    const idempotencyKey = `dl-${selectedMachine.id}-${Date.now()}`;
    const payload = {
      idempotency_key: idempotencyKey,
      machine_id: selectedMachine.id,
      job_card_id: matchingJc?.id,
      litres: Number(dieselLitres),
      filled_by: db.operators.find((o) => o.id === operatorId)?.name || 'Operator',
      notes: dieselNote,
    };
    if (!effectiveOnline) {
      await enqueueOfflineItem({
        id: idempotencyKey,
        endpoint: '/api/diesel',
        method: 'POST',
        payload,
        createdAt: new Date().toISOString(),
        label: `Diesel · ${selectedMachine.code} · ${dieselLitres} L`,
      });
      setQueueItems(await listOfflineItems());
      notify('ok', tr(lang, 'Diesel log saved offline in IndexedDB queue.', 'डीज़ल लॉग ऑफ़लाइन सुरक्षित हुआ।'));
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ anomaly: boolean; anomaly_pct?: number }>('/api/diesel', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await onRefresh();
      notify(
        res.anomaly ? 'error' : 'ok',
        res.anomaly
          ? tr(lang, `Diesel logged — ANOMALY FLAGGED (+${res.anomaly_pct}% above norm)!`, `डीज़ल दर्ज — मानक से ${res.anomaly_pct}% अधिक!`)
          : tr(lang, 'Diesel fill logged against machine.', 'डीज़ल खपत दर्ज की गई।')
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to log diesel');
    } finally {
      setBusy(false);
    }
  };

  const handleBreakdown = async () => {
    if (!selectedMachine) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ requeued_count: number }>('/api/breakdowns', {
        method: 'POST',
        body: JSON.stringify({
          machine_id: selectedMachine.id,
          reported_by: db.operators.find((o) => o.id === operatorId)?.name || 'Operator',
          description: bdDesc,
        }),
      });
      setBdOpen(false);
      await onRefresh();
      notify(
        'ok',
        tr(
          lang,
          `Breakdown sent to mechanic! ${res.requeued_count} waiting booking(s) re-queued & notified in Hindi.`,
          `मैकेनिक को अलर्ट भेजा गया! ${res.requeued_count} बुकिंग पुनः कतार में डाली गईं।`
        )
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Breakdown report failed');
    } finally {
      setBusy(false);
    }
  };

  const currentOp = db.operators.find((o) => o.id === operatorId);

  return (
    <div className="view-enter space-y-6">
      {/* Header with Offline Toggle & Sync Queue */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 hairline-b">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold">
            {tr(lang, 'Operator Field App (Offline PWA)', 'ऑपरेटर फील्ड ऐप (ऑफ़लाइन PWA)')}
          </h1>
          <p className="text-sm text-[var(--ink-secondary)] mt-1">
            {tr(
              lang,
              'Large touch controls for outdoor field work. Log hour meters, non-billable stuck time, confirmed acres, photos, diesel, and instant breakdowns.',
              'खेत में आसान उपयोग हेतु बड़े बटन। मीटर रीडिंग, फँसने का समय, पुष्ट एकड़, डीज़ल व खराबी दर्ज करें।'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!lockedOperatorId && (
            <select
              value={pickedOperatorId}
              onChange={(e) => setPickedOperatorId(e.target.value)}
              className="field-input w-auto text-xs py-1.5"
            >
              {db.operators.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} {o.on_leave ? '(Leave)' : ''}
                </option>
              ))}
            </select>
          )}
          <button
            onClick={() => setSimulateOffline((v) => !v)}
            className="btn-secondary text-xs"
          >
            {effectiveOnline ? <Wifi className="w-3.5 h-3.5 text-[var(--state-ok)]" /> : <WifiOff className="w-3.5 h-3.5 text-[var(--state-warn)]" />}
            {effectiveOnline ? tr(lang, 'Online (Test Offline)', 'ऑनलाइन') : tr(lang, 'Offline Queue Mode', 'ऑफ़लाइन मोड')}
          </button>
          {queueItems.length > 0 && (
            <button onClick={handleSyncQueue} disabled={busy || !effectiveOnline} className="btn-primary text-xs">
              <RefreshCw className="w-3.5 h-3.5" />
              {tr(lang, `Sync Queue (${queueItems.length})`, `सिंक (${queueItems.length})`)}
            </button>
          )}
        </div>
      </div>

      {/* Offline Queue Banner when items exist */}
      {queueItems.length > 0 && (
        <div className="surface-card p-4 bg-[var(--state-warn-bg)] border-[var(--state-warn)]/30 text-sm flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-[var(--ink-primary)]">
            {queueItems.length} {tr(lang, 'pending job card(s) stored safely in IndexedDB.', 'जॉब कार्ड ऑफ़लाइन सुरक्षित हैं।')}
          </span>
          <span className="text-xs text-[var(--ink-secondary)] font-mono-num">{queueItems[0].label}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Left: Active Field Job Execution */}
        <div className="xl:col-span-2 surface-card p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 hairline-b pb-4">
            <div>
              <p className="text-xs text-[var(--ink-muted)]">
                {tr(lang, 'Active Job Selection', 'आज का कार्य चुनें')} · {currentOp?.name}
              </p>
              <select
                className="field-input mt-1.5 font-medium"
                value={selectedBooking?.id || ''}
                onChange={(e) => setSelectedBookingId(e.target.value)}
              >
                {todaysJobs.map((b) => {
                  const fm = db.farmers.find((x) => x.id === b.farmer_id);
                  const vl = db.villages.find((x) => x.id === b.village_id);
                  return (
                    <option key={b.id} value={b.id}>
                      #Q{b.queue_number} · {fm?.name} ({vl?.name}) — {SERVICE_META[b.service_type].label}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {selectedBooking ? (
            <>
              {/* Large Touch Inputs: Hour Meter & Stuck Time */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--ink-secondary)]">
                    {tr(lang, 'Engine Hour Meter & Non-Billable Time', 'इंजन मीटर रीडिंग व गैर-बिल समय')}
                  </span>
                  {selectedBooking.service_type === 'rotavator' && (
                    <span className="status-pill status-pill-ok text-[11px]">
                      {tr(lang, 'Billable driver (hrs)', 'बिल आधार (घंटे)')}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="block">
                  <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Start Hour Meter', 'शुरू मीटर रीडिंग')}</span>
                  <input
                    type="number"
                    step="0.1"
                    className="field-input mt-1 min-h-[48px] text-lg font-mono-num"
                    value={startMeter}
                    onChange={(e) => setStartMeter(Number(e.target.value))}
                  />
                </label>
                <label className="block">
                  <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'End Hour Meter', 'अंतिम मीटर रीडिंग')}</span>
                  <input
                    type="number"
                    step="0.1"
                    className="field-input mt-1 min-h-[48px] text-lg font-mono-num"
                    value={endMeter}
                    onChange={(e) => setEndMeter(Number(e.target.value))}
                  />
                </label>
                <div>
                  <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Stuck / Idle (non-billable)', 'फँसने का समय (बिल में नहीं)')}</span>
                  <div className="flex gap-2 mt-1">
                    <input
                      type="number"
                      min="0"
                      className="field-input min-h-[48px] text-lg font-mono-num"
                      value={stuckMinutes}
                      onChange={(e) => setStuckMinutes(Math.max(0, Number(e.target.value)))}
                    />
                    <button
                      type="button"
                      onClick={toggleStuckTimer}
                      className={`min-h-[48px] px-3 whitespace-nowrap ${stuckRunning ? 'btn-primary' : 'btn-secondary'}`}
                      title="Toggle real-time stuck timer"
                    >
                      <Clock className="w-4 h-4" />
                      {stuckRunning ? formatMmSs(stuckElapsedSec) : tr(lang, 'Timer', 'चालू')}
                    </button>
                  </div>
                </div>
              </div>
              </div>

              {/* Farmer-Confirmed Area */}
              <div className="pt-2 hairline-t space-y-2 max-w-md">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Farmer-Confirmed Area (Acres)', 'पुष्ट किया क्षेत्रफल (एकड़)')}</span>
                  {selectedBooking.service_type !== 'rotavator' && (
                    <span className="status-pill status-pill-ok text-[11px]">
                      {tr(lang, 'Billable driver (acres)', 'बिल आधार (एकड़)')}
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  aria-label={tr(lang, 'Farmer-Confirmed Area (Acres)', 'पुष्ट किया क्षेत्रफल (एकड़)')}
                  className="field-input min-h-[48px] text-lg font-mono-num"
                  value={recordedAcres}
                  onChange={(e) => setRecordedAcres(Number(e.target.value))}
                />
                <div className="text-xs text-[var(--ink-secondary)] font-mono-num">
                  {tr(lang, 'Claimed field profile:', 'दर्ज खेत:')} <strong>{selectedField?.area_acres || 0} ac</strong>{' '}
                  ({selectedField?.original_value} {selectedField?.original_unit})
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={gpsBusy}
                    onClick={() => {
                      if (!navigator.geolocation) {
                        notify('error', tr(lang, 'GPS not supported on this device.', 'इस डिवाइस पर GPS उपलब्ध नहीं है।'));
                        return;
                      }
                      setGpsBusy(true);
                      navigator.geolocation.getCurrentPosition(
                        (pos) => {
                          setGpsPoints((prev) => [
                            ...prev,
                            { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) },
                          ]);
                          setGpsBusy(false);
                        },
                        (err) => {
                          notify('error', err.message || tr(lang, 'Unable to read GPS location.', 'GPS लोकेशन नहीं मिल सकी।'));
                          setGpsBusy(false);
                        },
                        { enableHighAccuracy: true, timeout: 8000 }
                      );
                    }}
                    className="btn-secondary min-h-[40px] px-3 text-xs"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[var(--accent-forest)]" />
                    {gpsBusy
                      ? tr(lang, 'Reading GPS…', 'GPS लोकेशन…')
                      : tr(lang, `Mark Field Corner (${gpsPoints.length})`, `खेत कोना जोड़ें (${gpsPoints.length})`)}
                  </button>
                  {gpsPoints.length >= 3 && (
                    <button
                      type="button"
                      onClick={() => setRecordedAcres(computePolygonAcres(gpsPoints))}
                      className="btn-secondary min-h-[40px] px-3 text-xs text-[var(--accent-forest)]"
                    >
                      {tr(lang, `Use GPS (${computePolygonAcres(gpsPoints)} ac)`, `GPS एकड़ लागू (${computePolygonAcres(gpsPoints)})`)}
                    </button>
                  )}
                  {gpsPoints.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setGpsPoints([])}
                      className="text-xs text-[var(--ink-muted)] hover:underline cursor-pointer"
                    >
                      {tr(lang, 'Clear GPS', 'साफ़ करें')}
                    </button>
                  )}
                </div>
              </div>

              {/* Photo Proof + Farmer Sign-Off */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 hairline-t">
                <div className="flex items-center gap-2">
                  <label className="flex-1 flex items-center gap-3 p-3 rounded-lg border border-[var(--line-strong)] cursor-pointer hover:bg-[var(--bg-subtle)] min-h-[56px]">
                    {photoDataUrl ? (
                      <img src={photoDataUrl} alt="Field proof" className="w-10 h-10 rounded-md object-cover border border-[var(--line-hairline)] shrink-0" />
                    ) : (
                      <Camera className="w-5 h-5 text-[var(--accent-forest)] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-medium">
                        {photoDataUrl ? tr(lang, 'Finished-field photo attached', 'खेत की फोटो संलग्न') : tr(lang, 'Capture Finished Field Photo', 'खेत की फोटो लें')}
                      </div>
                      <div className="text-xs text-[var(--ink-muted)]">
                        {tr(lang, 'Attached to the job card on lock', 'कार्य लॉक होने पर संलग्न रहेगा')}
                      </div>
                    </div>
                    <input type="file" accept="image/*" capture="environment" className="hidden" onChange={handlePhotoUpload} />
                  </label>
                  {photoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setPhotoDataUrl('')}
                      className="btn-secondary min-h-[56px] px-3 text-xs text-[var(--state-crit)]"
                      aria-label={tr(lang, 'Remove photo', 'फोटो हटाएं')}
                    >
                      {tr(lang, 'Remove', 'हटाएं')}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSignoffMethod('tap')}
                    className={`flex-1 min-h-[56px] rounded-lg border text-sm font-medium cursor-pointer ${
                      signoffMethod === 'tap'
                        ? 'border-[var(--accent-forest)] bg-[var(--accent-forest-soft)] text-[var(--accent-forest)]'
                        : 'border-[var(--line-strong)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    {tr(lang, 'Farmer Tap Sign-off', 'किसान टच सहमति')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSignoffMethod('otp')}
                    className={`flex-1 min-h-[56px] rounded-lg border text-sm font-medium cursor-pointer ${
                      signoffMethod === 'otp'
                        ? 'border-[var(--accent-forest)] bg-[var(--accent-forest-soft)] text-[var(--accent-forest)]'
                        : 'border-[var(--line-strong)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    {tr(lang, 'Farmer OTP', 'किसान OTP')}
                  </button>
                </div>
              </div>
              {signoffMethod === 'otp' && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSendOtp}
                      disabled={otpBusy || busy}
                      className="btn-secondary min-h-[44px] px-3.5 text-xs"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {otpBusy ? tr(lang, 'Sending…', 'भेज रहे हैं…') : tr(lang, 'Send 4-digit OTP', '4-अंक OTP भेजें')}
                    </button>
                    <input
                      placeholder={tr(lang, 'Enter 4-digit OTP', '4-अंक OTP दर्ज करें')}
                      maxLength={4}
                      inputMode="numeric"
                      className="field-input max-w-[180px] min-h-[44px] font-mono-num text-lg tracking-widest"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    />
                  </div>
                  {otpHint && (
                    <p className="text-xs text-[var(--state-warn)] font-medium">{otpHint}</p>
                  )}
                </div>
              )}

              {/* Live Zero-GST Bill Preview & Primary Lock Action */}
              {billPreview && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 hairline-t">
                  <div>
                    <div className="text-xs text-[var(--ink-muted)]">
                      {tr(lang, 'Auto-Computed Zero-GST Bill', 'स्वतः गणना (0% GST)')} · {billPreview.billableUnits}{' '}
                      {SERVICE_META[selectedBooking.service_type].unit} × ₹{selectedBooking.rate_applied}
                    </div>
                    <div className="font-mono-num text-3xl font-semibold text-[var(--ink-primary)] mt-0.5">
                      {formatINR(billPreview.amount)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleLockJob}
                    disabled={busy}
                    className="btn-primary min-h-[52px] px-6 text-sm"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {effectiveOnline
                      ? tr(lang, 'Lock Job & Generate Bill', 'कार्य लॉक करें व बिल बनाएं')
                      : tr(lang, 'Save Offline to Queue', 'ऑफ़लाइन सेव करें')}
                  </button>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-[var(--ink-muted)] py-8 text-center">
              {tr(lang, 'No active jobs pending execution.', 'अभी कोई कार्य लंबित नहीं है।')}
            </p>
          )}
        </div>

        {/* Right: Diesel Log + Instant Breakdown Button */}
        <div className="space-y-6">
          <div className="surface-card p-5 space-y-4">
            <div className="flex items-center gap-2 hairline-b pb-3">
              <Fuel className="w-4 h-4 text-[var(--accent-forest)]" />
              <h2 className="font-display text-lg font-semibold">
                {tr(lang, 'Log Diesel Fill', 'डीज़ल भराव दर्ज करें')}
              </h2>
            </div>
            <p className="text-xs text-[var(--ink-secondary)]">
              {selectedMachine?.code} · Norm: <span className="font-mono-num">{selectedMachine?.diesel_norm_per_unit} L/unit</span>. Alerts if &gt;{db.settings.diesel_anomaly_threshold_pct}% over norm.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Litres', 'लीटर')}</span>
                <input
                  type="number"
                  step="0.5"
                  className="field-input mt-1 min-h-[44px] font-mono-num"
                  value={dieselLitres}
                  onChange={(e) => setDieselLitres(Number(e.target.value))}
                />
              </label>
              <div className="flex flex-col justify-end pb-2">
                <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Amount', 'राशि')}</span>
                <span className="font-mono-num font-semibold text-base">
                  {formatINR(dieselLitres * db.settings.diesel_price_per_litre)}
                </span>
              </div>
            </div>
            <input
              className="field-input text-sm"
              placeholder="Pump / notes"
              value={dieselNote}
              onChange={(e) => setDieselNote(e.target.value)}
            />
            <button onClick={handleLogDiesel} disabled={busy} className="btn-secondary w-full min-h-[44px]">
              {tr(lang, 'Record Diesel Fill', 'डीज़ल दर्ज करें')}
            </button>
          </div>

          <div className="surface-card p-5 space-y-4">
            <div className="flex items-center gap-2 text-[var(--state-crit)]">
              <AlertTriangle className="w-4 h-4" />
              <h2 className="font-display text-lg font-semibold text-[var(--ink-primary)]">
                {tr(lang, 'Field Breakdown Alert', 'मशीन खराबी सूचना')}
              </h2>
            </div>
            {!bdOpen ? (
              <button
                onClick={() => setBdOpen(true)}
                className="w-full min-h-[52px] rounded-lg border border-[var(--state-crit)] text-[var(--state-crit)] font-semibold text-sm hover:bg-[var(--state-crit-bg)] transition-colors cursor-pointer"
              >
                {tr(lang, `Report Breakdown (${selectedMachine?.code || ''})`, `खराबी दर्ज करें (${selectedMachine?.code || ''})`)}
              </button>
            ) : (
              <div className="space-y-3">
                <textarea className="field-input min-h-[84px]" value={bdDesc} onChange={(e) => setBdDesc(e.target.value)} />
                <div className="flex gap-2">
                  <button
                    onClick={handleBreakdown}
                    disabled={busy}
                    className="flex-1 min-h-[44px] rounded-lg bg-[var(--state-crit)] text-[var(--state-crit-ink)] text-sm font-semibold cursor-pointer transition-opacity hover:opacity-90"
                  >
                    {tr(lang, 'Alert Mechanic & Re-queue', 'मैकेनिक को भेजें')}
                  </button>
                  <button onClick={() => setBdOpen(false)} className="btn-secondary">
                    {tr(lang, 'Cancel', 'रद्द')}
                  </button>
                </div>
              </div>
            )}
            <p className="text-xs text-[var(--ink-muted)]">
              {tr(
                lang,
                'Alerts mechanic immediately, marks machine unavailable, re-queues affected bookings, and notifies waiting farmers in Hindi.',
                'मैकेनिक को तुरंत सूचना जाती है व प्रभावित किसानों को हिंदी संदेश भेजा जाता है।'
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
