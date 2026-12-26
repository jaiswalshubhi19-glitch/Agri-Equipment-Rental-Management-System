import { useEffect, useRef, useState } from 'react';
import { Mic, PhoneMissed, MessageSquare, PhoneCall, Users, ScanText, Square, Upload, Search } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useDebouncedValue } from '../lib/hooks.ts';
import { EmptyState } from '../components/EmptyState.tsx';
import { convertToAcres, formatTimeShort, getLocalDateString, SERVICE_META } from '../shared/business.ts';
import type {
  CropType,
  DatabaseState,
  EnquiryChannel,
  EnquiryRequest,
  Language,
  ServiceType,
} from '../shared/types.ts';
import { tr } from '../lib/i18n.ts';

export function IntakeView({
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
  const [tab, setTab] = useState<'inbox' | 'direct' | 'bulk'>('inbox');
  const [busy, setBusy] = useState(false);

  // New enquiry form + audio recorder
  const [channel, setChannel] = useState<EnquiryChannel>('whatsapp_voice');
  const [phone, setPhone] = useState('5550100002');
  const [rawText, setRawText] = useState(
    'Namaste, Sanwer se bol raha hoon. Kal mere 12 bigha khet mein soybean ke liye seed drill chahiye.'
  );
  const [inboxSearch, setInboxSearch] = useState('');
  const debouncedInboxSearch = useDebouncedValue(inboxSearch, 180);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [audioBusy, setAudioBusy] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (!recording) return;
    const t = window.setInterval(() => setRecordSec((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [recording]);

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  // Draft booking confirmation drawer state
  const [selectedEnq, setSelectedEnq] = useState<EnquiryRequest | null>(null);
  const [draftFarmerId, setDraftFarmerId] = useState(db.farmers[0]?.id || '');
  const [draftFieldId, setDraftFieldId] = useState(db.fields[0]?.id || '');
  const [draftService, setDraftService] = useState<ServiceType>('seed_drill');
  const [draftCrop, setDraftCrop] = useState<CropType>('soybean');
  const [draftWindow, setDraftWindow] = useState(() => getLocalDateString());
  const [draftUnits, setDraftUnits] = useState<number>(5);

  // Bulk sarpanch group booking state
  const [bulkGroupId, setBulkGroupId] = useState(db.farmer_groups[0]?.id || '');
  const [bulkService, setBulkService] = useState<ServiceType>('seed_drill');
  const [bulkCrop, setBulkCrop] = useState<CropType>('soybean');
  const [bulkLines, setBulkLines] = useState(
    'Suresh Patel, 5550100201, 6, bigha\nMohan Verma, 5550100202, 8, bigha\nRatan Singh, 5550100203, 5, bigha'
  );

  // Bigha live calculator inside direct booking
  const [calcValue, setCalcValue] = useState(12);
  const [calcDistrict, setCalcDistrict] = useState('Indore');
  const districtFactor =
    db.bigha_factors.find((b) => b.district === calcDistrict)?.acres_per_bigha ?? 0.625;

  const farmerFields = db.fields.filter((f) => f.farmer_id === draftFarmerId);

  const openDraftFromEnquiry = (enq: EnquiryRequest) => {
    setSelectedEnq(enq);
    const fId = enq.farmer_id || db.farmers.find((f) => f.phone === enq.phone)?.id || db.farmers[0]?.id || '';
    setDraftFarmerId(fId);
    const matchedFields = db.fields.filter((fl) => fl.farmer_id === fId);
    setDraftFieldId(matchedFields[0]?.id || db.fields[0]?.id || '');
    const sType = enq.extracted?.service_type || 'seed_drill';
    setDraftService(sType);
    setDraftCrop(enq.extracted?.crop || 'soybean');
    setDraftWindow(enq.extracted?.preferred_date || new Date().toISOString().slice(0, 10));
    if (enq.extracted?.area_value) {
      const acres = convertToAcres(
        enq.extracted.area_value,
        enq.extracted.area_unit || 'bigha',
        districtFactor
      );
      setDraftUnits(sType === 'rotavator' ? Math.max(1, Math.round(acres * 0.5 * 10) / 10) : acres);
    } else if (matchedFields[0]) {
      setDraftUnits(sType === 'rotavator' ? Math.max(1, Math.round(matchedFields[0].area_acres * 0.5)) : matchedFields[0].area_acres);
    }
  };

  const handleLogEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await apiRequest<EnquiryRequest>('/api/enquiries', {
        method: 'POST',
        body: JSON.stringify({ channel, phone, raw_text: rawText, transcript: channel === 'whatsapp_voice' ? rawText : undefined }),
      });
      await onRefresh();
      notify('ok', tr(lang, `Enquiry saved (${created.channel.replace('_', ' ')}).`, 'पूछताछ सफलतापूर्वक दर्ज की गई।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save enquiry');
    } finally {
      setBusy(false);
    }
  };

  const handleMissedCallWebhook = async () => {
    setBusy(true);
    try {
      await apiRequest('/api/webhooks/missed-call', {
        method: 'POST',
        body: JSON.stringify({ phone: '5550100007' }),
      });
      await onRefresh();
      notify('ok', tr(lang, 'Simulated missed call webhook auto-created an enquiry.', 'मिस्ड कॉल अपने आप पूछताछ सूची में जुड़ गई।'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Webhook failed');
    } finally {
      setBusy(false);
    }
  };

  const handleExtractVoice = async (enq: EnquiryRequest, mode: 'gemini' | 'local') => {
    setBusy(true);
    try {
      const text = enq.transcript || enq.raw_text;
      await apiRequest('/api/ai/parse-voice', {
        method: 'POST',
        body: JSON.stringify({ enquiry_id: enq.id, transcript: text, mode }),
      });
      await onRefresh();
      notify(
        'ok',
        mode === 'gemini'
          ? tr(lang, 'Gemini extracted booking fields as DRAFT (never auto-confirmed).', 'Gemini द्वारा ड्राफ्ट बुकिंग विवरण निकाला गया।')
          : tr(lang, 'Local parser extracted village, crop, and bigha into DRAFT.', 'गाँव, फसल व बीघा ड्राफ्ट में निकाले गए।')
      );
    } catch (err) {
      notify(
        'error',
        err instanceof Error
          ? `${err.message} Try "Extract (Local Rules)" if no API key is configured.`
          : 'Extraction failed'
      );
    } finally {
      setBusy(false);
    }
  };

  const processAudioBlob = async (blob: Blob, filename: string) => {
    if (blob.size > 5 * 1024 * 1024) {
      notify('error', tr(lang, 'Audio file is larger than 5 MB.', 'ऑडियो फ़ाइल 5 MB से बड़ी है।'));
      return;
    }
    setAudioBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read audio file'));
        reader.readAsDataURL(blob);
      });
      const created = await apiRequest<EnquiryRequest>('/api/enquiries', {
        method: 'POST',
        body: JSON.stringify({
          channel: 'whatsapp_voice',
          phone,
          raw_text: `Voice note (${filename})`,
          audio_filename: filename,
        }),
      });
      const res = await apiRequest<{ transcript: string }>('/api/ai/parse-audio', {
        method: 'POST',
        body: JSON.stringify({
          enquiry_id: created.id,
          audio_base64: dataUrl,
          mime_type: blob.type || 'audio/webm',
          filename,
        }),
        timeoutMs: 30000,
      });
      setChannel('whatsapp_voice');
      setRawText(res.transcript);
      await onRefresh();
      notify('ok', tr(lang, 'Voice note transcribed & draft booking created!', 'वॉयस नोट ट्रांसक्राइब होकर ड्राफ्ट तैयार हो गया!'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Audio transcription failed.');
    } finally {
      setAudioBusy(false);
    }
  };

  const handleToggleRecording = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      notify('error', tr(lang, 'Microphone recording is not supported in this browser.', 'इस ब्राउज़र में रिकॉर्डिंग उपलब्ध नहीं है।'));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((trck) => trck.stop());
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        if (blob.size > 0) {
          processAudioBlob(blob, `voice-${Date.now()}.webm`);
        }
      };
      mediaRecorderRef.current = recorder;
      setRecordSec(0);
      recorder.start();
      setRecording(true);
    } catch {
      notify('error', tr(lang, 'Microphone permission denied. Upload an audio file instead.', 'माइक्रोफ़ोन अनुमति नहीं मिली। ऑडियो फ़ाइल अपलोड करें।'));
    }
  };

  const handleAudioFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      processAudioBlob(file, file.name);
    }
  };

  const filteredEnquiries = db.enquiries.filter((enq) => {
    const q = debouncedInboxSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (enq.farmer_name || '').toLowerCase().includes(q) ||
      enq.phone.toLowerCase().includes(q) ||
      (enq.raw_text || '').toLowerCase().includes(q) ||
      (enq.transcript || '').toLowerCase().includes(q) ||
      (enq.extracted?.village_name || '').toLowerCase().includes(q)
    );
  });

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const bk = await apiRequest<{ queue_number: number }>('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          farmer_id: draftFarmerId,
          field_id: draftFieldId,
          service_type: draftService,
          crop: draftCrop,
          requested_window: draftWindow,
          estimate_units: Number(draftUnits),
          enquiry_id: selectedEnq?.id,
        }),
      });
      setSelectedEnq(null);
      await onRefresh();
      notify(
        'ok',
        tr(
          lang,
          `Booking confirmed! Queue #${bk.queue_number}. Hindi WhatsApp confirmation logged.`,
          `बुकिंग कन्फर्म! कतार क्र. #${bk.queue_number}। हिंदी संदेश भेजा गया।`
        )
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create booking');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const family_entries = bulkLines
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => {
          const [nm, ph, val, unit] = line.split(',').map((s) => s.trim());
          return { name: nm, phone: ph, area_value: Number(val) || 4, unit: unit || 'bigha' };
        });
      const res = await apiRequest<{ count: number }>('/api/bookings/bulk', {
        method: 'POST',
        body: JSON.stringify({
          group_id: bulkGroupId,
          service_type: bulkService,
          crop: bulkCrop,
          family_entries,
        }),
      });
      await onRefresh();
      notify('ok', tr(lang, `Created ${res.count} group bookings with agreed group rate.`, `समूह दर पर ${res.count} परिवारों की बुकिंग दर्ज हुई।`));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Bulk booking failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="view-enter space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 hairline-b">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold">
            {tr(lang, 'Enquiries & Voice Intake', 'पूछताछ व वॉयस बुकिंग इनबॉक्स')}
          </h1>
          <p className="text-sm text-[var(--ink-secondary)] mt-1">
            {tr(
              lang,
              'Every phone call, missed call, WhatsApp message, and voice note creates a tracked record. Drafts are never auto-confirmed.',
              'हर कॉल, मिस्ड कॉल, व्हाट्सएप संदेश व वॉयस नोट सुरक्षित दर्ज होता है। ड्राफ्ट अपने आप कन्फर्म नहीं होते।'
            )}
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[var(--bg-subtle)] rounded-lg shrink-0 max-w-full overflow-x-auto">
          {[
            { id: 'inbox', label: tr(lang, 'Enquiry Inbox', 'इनबॉक्स') },
            { id: 'direct', label: tr(lang, 'New Booking', 'सीधी बुकिंग') },
            { id: 'bulk', label: tr(lang, 'Group Bulk', 'समूह बुकिंग') },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as 'inbox' | 'direct' | 'bulk')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                tab === t.id
                  ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'inbox' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
          {/* Inbox List */}
          <div className="xl:col-span-2 surface-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 hairline-b bg-[var(--bg-subtle)]">
              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <Search className="w-3.5 h-3.5 text-[var(--ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={inboxSearch}
                  onChange={(e) => setInboxSearch(e.target.value)}
                  placeholder={tr(lang, 'Search farmer, phone, village…', 'किसान, फोन या गाँव खोजें…')}
                  className="field-input pl-8 py-1.5 text-xs"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-[var(--ink-secondary)]">
                  {filteredEnquiries.length}/{db.enquiries.length}
                </span>
                <button onClick={handleMissedCallWebhook} disabled={busy} className="btn-secondary text-xs">
                  <PhoneMissed className="w-3.5 h-3.5" />
                  {tr(lang, 'Simulate Missed Call', 'मिस्ड कॉल टेस्ट करें')}
                </button>
              </div>
            </div>
            <div className="divide-y divide-[var(--line-hairline)]">
              {filteredEnquiries.length === 0 ? (
                <EmptyState
                  icon={Search}
                  title={tr(lang, 'No matching enquiries', 'कोई मिलती पूछताछ नहीं मिली')}
                  description={tr(lang, 'Try clearing your search or capture a new voice/text enquiry.', 'खोज साफ़ करें या नई पूछताछ दर्ज करें।')}
                />
              ) : filteredEnquiries.map((enq) => {
                const Icon =
                  enq.channel === 'whatsapp_voice'
                    ? Mic
                    : enq.channel === 'missed_call'
                    ? PhoneMissed
                    : enq.channel === 'whatsapp_text'
                    ? MessageSquare
                    : PhoneCall;
                return (
                  <div key={enq.id} className="p-5 flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm">
                        <Icon className="w-4 h-4 text-[var(--accent-forest)] shrink-0" />
                        <span className="font-semibold text-[var(--ink-primary)]">
                          {enq.farmer_name || enq.phone}
                        </span>
                        <span className="text-[var(--ink-muted)]">·</span>
                        <span className="font-mono-num text-xs text-[var(--ink-muted)]">{enq.phone}</span>
                        <span className="text-[var(--ink-muted)]">·</span>
                        <span className="text-xs text-[var(--ink-muted)]">{formatTimeShort(enq.created_at)}</span>
                      </div>
                      <span
                        className={`text-xs font-medium ${
                          enq.status === 'converted'
                            ? 'text-[var(--state-ok)]'
                            : enq.status === 'draft_ready'
                            ? 'text-[var(--state-warn)]'
                            : 'text-[var(--ink-secondary)]'
                        }`}
                      >
                        {enq.status === 'converted'
                          ? tr(lang, 'Converted', 'बुक हो गई')
                          : enq.status === 'draft_ready'
                          ? tr(lang, 'Draft ready for staff review', 'ड्राफ्ट समीक्षा हेतु तैयार')
                          : tr(lang, 'New · Needs follow-up', 'नई पूछताछ')}
                      </span>
                    </div>

                    <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
                      {enq.transcript || enq.raw_text}
                    </p>

                    {enq.extracted && (
                      <div className="text-xs text-[var(--ink-secondary)] font-mono-num bg-[var(--bg-subtle)] px-3 py-2 rounded-md">
                        {tr(lang, 'Extracted draft:', 'निकाला गया ड्राफ्ट:')} {enq.extracted.village_name || '—'} ·{' '}
                        {enq.extracted.service_type ? SERVICE_META[enq.extracted.service_type].label : '—'} ·{' '}
                        {enq.extracted.crop || '—'} ·{' '}
                        {enq.extracted.area_value
                          ? `${enq.extracted.area_value} ${enq.extracted.area_unit || 'bigha'} (${convertToAcres(
                              enq.extracted.area_value,
                              enq.extracted.area_unit || 'bigha',
                              districtFactor
                            )} ac)`
                          : '—'}
                      </div>
                    )}

                    {enq.status !== 'converted' && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          onClick={() => openDraftFromEnquiry(enq)}
                          className="btn-primary text-xs py-1.5 px-3"
                        >
                          {tr(lang, 'Review & Convert to Booking', 'समीक्षा करें व बुक करें')}
                        </button>
                        {enq.channel !== 'missed_call' && (
                          <>
                            <button
                              onClick={() => handleExtractVoice(enq, 'gemini')}
                              disabled={busy}
                              className="btn-secondary text-xs py-1.5 px-3"
                            >
                              <ScanText className="w-3.5 h-3.5" />
                              {tr(lang, 'Extract with Gemini', 'Gemini से निकालें')}
                            </button>
                            <button
                              onClick={() => handleExtractVoice(enq, 'local')}
                              disabled={busy}
                              className="btn-secondary text-xs py-1.5 px-3"
                            >
                              {tr(lang, 'Extract (Local Rules)', 'लोकल नियम')}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Log New Enquiry + Review Draft Form */}
          <div className="space-y-6">
            {selectedEnq ? (
              <form onSubmit={handleConfirmBooking} className="surface-card p-5 space-y-4">
                <div className="flex items-center justify-between hairline-b pb-3">
                  <h2 className="font-display text-lg font-semibold">
                    {tr(lang, 'Confirm Draft Booking', 'ड्राफ्ट बुकिंग पक्की करें')}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSelectedEnq(null)}
                    className="text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                  >
                    {tr(lang, 'Cancel', 'रद्द')}
                  </button>
                </div>
                <div className="space-y-3 text-sm">
                  <label className="block">
                    <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Farmer', 'किसान')}</span>
                    <select
                      className="field-input mt-1"
                      value={draftFarmerId}
                      onChange={(e) => {
                        setDraftFarmerId(e.target.value);
                        const fl = db.fields.find((x) => x.farmer_id === e.target.value);
                        if (fl) setDraftFieldId(fl.id);
                      }}
                    >
                      {db.farmers.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name} ({f.phone})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Field (stored in acres)', 'खेत (एकड़ में सुरक्षित)')}</span>
                    <select className="field-input mt-1" value={draftFieldId} onChange={(e) => setDraftFieldId(e.target.value)}>
                      {(farmerFields.length > 0 ? farmerFields : db.fields).map((fl) => (
                        <option key={fl.id} value={fl.id}>
                          {fl.name} — {fl.area_acres} ac ({fl.original_value} {fl.original_unit})
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block">
                      <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Service', 'सेवा')}</span>
                      <select
                        className="field-input mt-1"
                        value={draftService}
                        onChange={(e) => setDraftService(e.target.value as ServiceType)}
                      >
                        {(Object.keys(SERVICE_META) as ServiceType[]).map((st) => (
                          <option key={st} value={st}>
                            {lang === 'hi' ? SERVICE_META[st].labelHi : SERVICE_META[st].label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Crop', 'फसल')}</span>
                      <select className="field-input mt-1" value={draftCrop} onChange={(e) => setDraftCrop(e.target.value as CropType)}>
                        <option value="soybean">Soybean</option>
                        <option value="wheat">Wheat</option>
                        <option value="gram">Gram</option>
                        <option value="maize">Maize</option>
                      </select>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="text-xs text-[var(--ink-muted)]">
                        {tr(lang, `Estimate (${SERVICE_META[draftService].unit})`, `अनुमान (${SERVICE_META[draftService].unitHi})`)}
                      </span>
                      <input
                        type="number"
                        step="0.1"
                        min="0.5"
                        className="field-input mt-1 font-mono-num"
                        value={draftUnits}
                        onChange={(e) => setDraftUnits(Number(e.target.value))}
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Preferred Date', 'तारीख')}</span>
                      <input
                        type="date"
                        className="field-input mt-1 font-mono-num"
                        value={draftWindow}
                        onChange={(e) => setDraftWindow(e.target.value)}
                      />
                    </label>
                  </div>
                </div>
                <button type="submit" disabled={busy} className="btn-primary w-full py-2.5">
                  {tr(lang, 'Confirm & Send Hindi WhatsApp', 'कन्फर्म करें और हिंदी संदेश भेजें')}
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogEnquiry} className="surface-card p-5 space-y-4">
                <h2 className="font-display text-lg font-semibold hairline-b pb-3">
                  {tr(lang, 'Capture New Enquiry', 'नई पूछताछ दर्ज करें')}
                </h2>
                <label className="block">
                  <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Channel', 'माध्यम')}</span>
                  <select className="field-input mt-1" value={channel} onChange={(e) => setChannel(e.target.value as EnquiryChannel)}>
                    <option value="whatsapp_voice">WhatsApp Voice Note (Transcript)</option>
                    <option value="whatsapp_text">WhatsApp Text</option>
                    <option value="call">Phone Call</option>
                    <option value="missed_call">Missed Call</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Farmer Phone', 'किसान का नंबर')}</span>
                  <input className="field-input mt-1 font-mono-num" value={phone} onChange={(e) => setPhone(e.target.value)} required />
                </label>
                <label className="block">
                  <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Message / Hindi Voice Transcript', 'संदेश / आवाज़ का विवरण')}</span>
                  <textarea className="field-input mt-1 min-h-[96px]" value={rawText} onChange={(e) => setRawText(e.target.value)} />
                </label>
                <div className="space-y-2 pt-1 hairline-t">
                  <span className="block text-xs text-[var(--ink-muted)]">
                    {tr(lang, 'Record or Upload Voice Note (Hindi / Hinglish)', 'वॉयस नोट रिकॉर्ड या अपलोड करें')}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleToggleRecording}
                      disabled={audioBusy}
                      className={`text-xs flex-1 min-w-[130px] ${recording ? 'btn-primary' : 'btn-secondary'}`}
                    >
                      {recording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      {recording
                        ? tr(lang, `Stop (${recordSec}s)`, `रोकें (${recordSec}s)`)
                        : audioBusy
                        ? tr(lang, 'Transcribing…', 'सुन रहे हैं…')
                        : tr(lang, 'Record Audio', 'आवाज़ रिकॉर्ड करें')}
                    </button>
                    <label className="btn-secondary text-xs flex-1 min-w-[130px] cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      {tr(lang, 'Upload Audio', 'ऑडियो अपलोड')}
                      <input type="file" accept="audio/*" className="hidden" onChange={handleAudioFileChange} disabled={audioBusy || recording} />
                    </label>
                  </div>
                </div>
                <button type="submit" disabled={busy || audioBusy} className="btn-primary w-full py-2.5">
                  {tr(lang, 'Save to Enquiry Inbox', 'इनबॉक्स में सेव करें')}
                </button>
              </form>
            )}

            {/* Bigha to Acre Reference */}
            <div className="surface-card p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                {tr(lang, 'Bigha to Acre Converter', 'बीघा से एकड़ कन्वर्टर')}
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  min="0.5"
                  step="0.5"
                  className="field-input font-mono-num"
                  value={calcValue}
                  onChange={(e) => setCalcValue(Number(e.target.value))}
                />
                <select className="field-input" value={calcDistrict} onChange={(e) => setCalcDistrict(e.target.value)}>
                  {db.bigha_factors.map((b) => (
                    <option key={b.id} value={b.district}>
                      {b.district} ({b.acres_per_bigha})
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-xs text-[var(--ink-secondary)] font-mono-num">
                {calcValue} bigha × {districtFactor} = <strong>{convertToAcres(calcValue, 'bigha', districtFactor)} acres</strong>
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'direct' && (
        <form onSubmit={handleConfirmBooking} className="surface-card p-6 max-w-2xl space-y-4">
          <h2 className="font-display text-xl font-semibold">
            {tr(lang, 'Create Direct Booking (Returning Farmer)', 'सीधी बुकिंग (पंजीकृत किसान)')}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Farmer', 'किसान')}</span>
              <select
                className="field-input mt-1"
                value={draftFarmerId}
                onChange={(e) => {
                  setDraftFarmerId(e.target.value);
                  const fl = db.fields.find((x) => x.farmer_id === e.target.value);
                  if (fl) setDraftFieldId(fl.id);
                }}
              >
                {db.farmers.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} · {db.villages.find((v) => v.id === f.village_id)?.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Saved Field (auto-suggested)', 'खेत (स्वतः चयन)')}</span>
              <select className="field-input mt-1" value={draftFieldId} onChange={(e) => setDraftFieldId(e.target.value)}>
                {(farmerFields.length > 0 ? farmerFields : db.fields).map((fl) => (
                  <option key={fl.id} value={fl.id}>
                    {fl.name} — {fl.area_acres} ac
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Service', 'सेवा')}</span>
              <select className="field-input mt-1" value={draftService} onChange={(e) => setDraftService(e.target.value as ServiceType)}>
                {(Object.keys(SERVICE_META) as ServiceType[]).map((st) => (
                  <option key={st} value={st}>
                    {lang === 'hi' ? SERVICE_META[st].labelHi : SERVICE_META[st].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Crop', 'फसल')}</span>
              <select className="field-input mt-1" value={draftCrop} onChange={(e) => setDraftCrop(e.target.value as CropType)}>
                <option value="soybean">Soybean</option>
                <option value="wheat">Wheat</option>
                <option value="gram">Gram</option>
                <option value="maize">Maize</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">
                {tr(lang, `Estimated ${SERVICE_META[draftService].unit}s`, `अनुमानित ${SERVICE_META[draftService].unitHi}`)}
              </span>
              <input
                type="number"
                step="0.1"
                min="0.5"
                className="field-input mt-1 font-mono-num"
                value={draftUnits}
                onChange={(e) => setDraftUnits(Number(e.target.value))}
              />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Requested Date', 'आवश्यक तारीख')}</span>
              <input type="date" className="field-input mt-1 font-mono-num" value={draftWindow} onChange={(e) => setDraftWindow(e.target.value)} />
            </label>
          </div>
          <button type="submit" disabled={busy} className="btn-primary py-2.5 px-6">
            {tr(lang, 'Add to Fair Queue & Notify in Hindi', 'कतार में जोड़ें व हिंदी संदेश भेजें')}
          </button>
        </form>
      )}

      {tab === 'bulk' && (
        <form onSubmit={handleBulkSubmit} className="surface-card p-6 max-w-2xl space-y-4">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-[var(--accent-forest)]" />
            <h2 className="font-display text-xl font-semibold">
              {tr(lang, 'Sarpanch / Farmer Group Bulk Booking', 'सरपंच / किसान समूह सामूहिक बुकिंग')}
            </h2>
          </div>
          <p className="text-xs text-[var(--ink-secondary)]">
            {tr(
              lang,
              'Enter one family per line as: Name, Phone, Area, Unit (bigha or acre). Agreed group price list is applied automatically.',
              'हर पंक्ति में एक परिवार लिखें: नाम, फोन, क्षेत्रफल, इकाई (bigha या acre)। समूह दर अपने आप लागू होगी।'
            )}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Farmer Group', 'किसान समूह')}</span>
              <select className="field-input mt-1" value={bulkGroupId} onChange={(e) => setBulkGroupId(e.target.value)}>
                {db.farmer_groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} (-{g.discount_pct}%)
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Service', 'सेवा')}</span>
              <select className="field-input mt-1" value={bulkService} onChange={(e) => setBulkService(e.target.value as ServiceType)}>
                {(Object.keys(SERVICE_META) as ServiceType[]).map((st) => (
                  <option key={st} value={st}>
                    {lang === 'hi' ? SERVICE_META[st].labelHi : SERVICE_META[st].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-[var(--ink-muted)]">{tr(lang, 'Crop', 'फसल')}</span>
              <select className="field-input mt-1" value={bulkCrop} onChange={(e) => setBulkCrop(e.target.value as CropType)}>
                <option value="soybean">Soybean</option>
                <option value="wheat">Wheat</option>
              </select>
            </label>
          </div>
          <textarea
            className="field-input font-mono-num text-xs min-h-[140px]"
            value={bulkLines}
            onChange={(e) => setBulkLines(e.target.value)}
          />
          <button type="submit" disabled={busy} className="btn-primary py-2.5 px-6">
            {tr(lang, 'Create Bulk Group Bookings', 'सभी परिवारों की बुकिंग दर्ज करें')}
          </button>
        </form>
      )}
    </div>
  );
}
