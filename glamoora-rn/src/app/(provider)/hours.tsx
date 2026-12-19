import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { TopBar } from '../../components/topbar';
import { Btn, Card, Note } from '../../components/ui';
import { addBlocked, addBreak, removeBlocked, removeBreak, setAvailability } from '../../db/core';
import { useApp } from '../../store';
import { C, R, SERIF } from '../../theme';
import { dISO, todayISO, WEEKDAYS } from '../../utils';

const TIMES: string[] = (() => {
  const out: string[] = [];
  for (let m = 0; m < 24 * 60; m += 30) {
    out.push(String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
  }
  return out;
})();

export default function HoursScreen() {
  const app = useApp();
  const p = app.db.profiles.find((x) => x.userId === app.user?.id);
  const [breakDay, setBreakDay] = useState<number | null>(null);
  if (!p) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  const today = new Date().getDay();

  const winFor = (day: number) => {
    const list = app.db.availability.filter((a) => a.providerId === p.id && a.active && a.day === day);
    if (!list.length) return null;
    list.sort((a, b) => a.start.localeCompare(b.start));
    return list[0];
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar back title="Availability" sub="Weekly hours, breaks & blocked dates" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 , width: '100%', maxWidth: 560, alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
          <Note style={{ marginBottom: 14 }}>Changes apply immediately to the slots customers can book. Existing bookings are never affected.</Note>
          {WEEKDAYS.map((nm, i) => {
            const w = winFor(i);
            const brs = app.db.breaks.filter((b) => b.providerId === p.id && b.day === i);
            return (
              <Card key={nm} style={{ marginBottom: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
                  <Pressable
                    onPress={() => { setAvailability(p.id, i, !w); app.bump(); }}
                    style={{ width: 42, height: 25, borderRadius: 999, backgroundColor: w ? C.green : C.line2, justifyContent: 'center', paddingHorizontal: 3, marginRight: 10 }}
                  >
                    <View style={{ width: 19, height: 19, borderRadius: 9.5, backgroundColor: C.white, transform: [{ translateX: w ? 17 : 0 }], boxShadow: '0 1px 2px rgba(0,0,0,0.22)' }} />
                  </Pressable>
                  <Text style={{ color: C.ink, fontSize: 14, fontWeight: '700' }}>{nm}</Text>
                  {i === today ? (
                    <View style={{ backgroundColor: C.brand100, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, marginLeft: 8 }}>
                      <Text style={{ fontSize: 10, color: C.brand800, fontWeight: '600' }}>today</Text>
                    </View>
                  ) : null}
                </View>
                {w ? (
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                    <TimePick value={w.start} onChange={(v) => { setAvailability(p.id, i, true, v, w.end); app.bump(); }} />
                    <Text style={{ color: C.ink3, fontSize: 12 }}>to</Text>
                    <TimePick value={w.end} onChange={(v) => { setAvailability(p.id, i, true, w.start, v); app.bump(); }} />
                  </View>
                ) : (
                  <Text style={{ color: C.ink3, fontSize: 12.5 }}>Closed</Text>
                )}
                {brs.length ? (
                  <View style={{ marginTop: 8, gap: 6 }}>
                    {brs.map((b) => (
                      <View key={b.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <View style={{ backgroundColor: C.white, borderWidth: 1, borderColor: C.line2, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
                          <Text style={{ fontSize: 12, color: C.ink2, fontWeight: '500' }}>{b.start}–{b.end}</Text>
                        </View>
                        <View style={{ flex: 1 }} />
                        <Btn label="Remove break" variant="d" size="xs" onPress={() => { removeBreak(b.id); app.bump(); }} />
                      </View>
                    ))}
                  </View>
                ) : null}
                <Btn label="Add break" variant="o" size="xs" icon="add" style={{ marginTop: 8, alignSelf: 'flex-start' }} onPress={() => setBreakDay(i)} />
              </Card>
            );
          })}

          <Text style={{ fontFamily: SERIF, fontSize: 18, color: C.ink, fontWeight: '600', marginTop: 18, marginBottom: 10 }}>Blocked dates</Text>
          <BlockForm />
          <Card flush>
            {app.db.blocked.filter((k) => k.providerId === p.id).sort((a, b) => a.start.localeCompare(b.start)).map((k) => (
              <View key={k.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 11, padding: 12, borderBottomWidth: 1, borderBottomColor: C.line }}>
                <View style={{ width: 38, height: 38, borderRadius: R.md, backgroundColor: C.brand50, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="ban" size={17} color={C.brand700} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, color: C.ink, fontWeight: '700' }}>{k.start.slice(11, 16)}–{k.end.slice(11, 16)} · {k.start.slice(0, 10)}</Text>
                  <Text style={{ fontSize: 11.5, color: C.ink3 }}>{k.reason || 'Blocked'}</Text>
                </View>
                <Btn label="Remove" variant="d" size="xs" onPress={() => { removeBlocked(k.id); app.bump(); }} />
              </View>
            ))}
            {!app.db.blocked.some((k) => k.providerId === p.id) ? (
              <Text style={{ color: C.ink3, fontSize: 12.5, padding: 12 }}>No blocked times. You are open per your weekly hours.</Text>
            ) : null}
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>

      {breakDay !== null ? (
        <TimeSheet
          title="Add a break"
          a="12:30"
          b="13:30"
          onConfirm={(s, e) => {
            if (parseInt(s) >= parseInt(e)) {
              app.showToast('Break end must be after start');
              return;
            }
            addBreak(p.id, breakDay, s, e);
            app.bump();
            setBreakDay(null);
          }}
          onClose={() => setBreakDay(null)}
        />
      ) : null}
    </View>
  );
}

function TimePick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Select time, currently ${value}`}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: C.line2, borderRadius: R.md, backgroundColor: C.bg, padding: 10, paddingHorizontal: 12, minWidth: 0 }}
      >
        <Text style={{ fontSize: 13.5, color: C.ink, fontWeight: '600' }}>{value}</Text>
        <Ionicons name="chevron-down" size={14} color={C.ink3} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(28,24,21,0.45)', padding: 24 }}>
          <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={() => setOpen(false)} />
          <View style={{ width: '100%', maxWidth: 320, backgroundColor: C.white, borderRadius: R.xl, borderWidth: 1, borderColor: C.line, padding: 14, boxShadow: '0 18px 40px -12px rgba(28,24,21,0.35)' }}>
            <Text style={{ fontFamily: SERIF, fontSize: 19, color: C.ink, fontWeight: '600', marginBottom: 10 }}>Select time</Text>
            <ScrollView style={{ maxHeight: 340 }} keyboardShouldPersistTaps="handled">
              {TIMES.map((t) => (
                <Pressable
                  key={t}
                  onPress={() => { onChange(t); setOpen(false); }}
                  style={{ paddingHorizontal: 12, paddingVertical: 10, borderRadius: R.sm, backgroundColor: t === value ? C.brand50 : 'transparent' }}
                >
                  <Text style={{ fontSize: 14, color: t === value ? C.brand700 : C.ink, fontWeight: t === value ? '700' : '400' }}>{t}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Btn label="Cancel" variant="o" size="sm" block style={{ marginTop: 10 }} onPress={() => setOpen(false)} />
          </View>
        </View>
      </Modal>
    </>
  );
}

function monthCells(view: Date): (string | null)[] {
  const first = new Date(view.getFullYear(), view.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const total = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  const cells: (string | null)[] = Array.from({ length: offset }, () => null);
  for (let day = 1; day <= total; day++) cells.push(dISO(new Date(view.getFullYear(), view.getMonth(), day)));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function shiftMonth(view: Date, delta: number): Date {
  return new Date(view.getFullYear(), view.getMonth() + delta, 1);
}

function toMin(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

function datesBetween(startIso: string, endIso: string): string[] {
  const out: string[] = [];
  const d = new Date(startIso + 'T00:00:00');
  const last = new Date(endIso + 'T00:00:00');
  while (d <= last) {
    out.push(dISO(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

function fmtBlockDate(iso: string): string {
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-MY', { day: 'numeric', month: 'short' });
}

function BlockForm() {
  const app = useApp();
  const p = app.db.profiles.find((x) => x.userId === app.user?.id)!;
  const now = new Date();
  const today = todayISO();
  const [view, setView] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const [rangeStart, setRangeStart] = useState<string | null>(null);
  const [rangeEnd, setRangeEnd] = useState<string | null>(null);
  const [start, setStart] = useState('10:00');
  const [end, setEnd] = useState('12:00');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const prevDisabled = view.getTime() <= currentMonth.getTime();
  const rangeLast = rangeEnd || rangeStart;
  const selectedDates = rangeStart && rangeLast ? datesBetween(rangeStart, rangeLast) : [];
  const cells = monthCells(view);

  const pickDate = (iso: string) => {
    setErr(null);
    if (!rangeStart || rangeEnd) {
      setRangeStart(iso);
      setRangeEnd(null);
      return;
    }
    if (iso < rangeStart) {
      setRangeStart(iso);
      setRangeEnd(rangeStart);
      return;
    }
    setRangeEnd(iso);
  };

  const submit = async () => {
    setErr(null);
    if (!rangeStart) {
      setErr('Pick a date first.');
      return;
    }
    if (toMin(end) <= toMin(start)) {
      setErr('End time must be after the start time.');
      return;
    }
    if (selectedDates.length > 60) {
      setErr('Please block 60 days or fewer at a time.');
      return;
    }
    setBusy(true);
    let added = 0;
    for (const date of selectedDates) {
      const res = await addBlocked(p.id, date, start, end, reason.trim());
      if (res.err) {
        setBusy(false);
        if (added > 0) {
          app.bump();
          setErr(`Blocked ${added} day${added === 1 ? '' : 's'}, but ${fmtBlockDate(date)} failed: ${res.err}`);
          setRangeStart(date);
          setRangeEnd(rangeLast);
        } else {
          setErr(res.err);
        }
        return;
      }
      added++;
    }
    setBusy(false);
    setReason('');
    setRangeStart(null);
    setRangeEnd(null);
    app.bump();
    app.showToast(selectedDates.length === 1 ? 'Time blocked' : `${selectedDates.length} days blocked`);
  };

  return (
    <Card style={{ marginBottom: 12 }}>
      <Text style={{ fontSize: 11.5, fontWeight: '700', color: C.ink2, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 8 }}>Pick a date or date range</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <Pressable
          disabled={prevDisabled}
          onPress={() => setView(shiftMonth(view, -1))}
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          style={{ width: 34, height: 34, borderRadius: R.sm, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', backgroundColor: C.white, opacity: prevDisabled ? 0.35 : 1 }}
        >
          <Ionicons name="chevron-back" size={17} color={C.ink} />
        </Pressable>
        <Text style={{ fontSize: 14, fontWeight: '700', color: C.ink }}>
          {view.toLocaleDateString('en-MY', { month: 'long', year: 'numeric' })}
        </Text>
        <Pressable
          onPress={() => setView(shiftMonth(view, 1))}
          accessibilityRole="button"
          accessibilityLabel="Next month"
          style={{ width: 34, height: 34, borderRadius: R.sm, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', backgroundColor: C.white }}
        >
          <Ionicons name="chevron-forward" size={17} color={C.ink} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', marginBottom: 2 }}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
          <Text key={i} style={{ width: `${100 / 7}%`, textAlign: 'center', fontSize: 10.5, fontWeight: '700', color: C.ink3 }}>{d}</Text>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {cells.map((day, i) => {
          if (!day) return <View key={`blank-${i}`} style={{ width: `${100 / 7}%`, padding: 3 }} />;
          const past = day < today;
          const selected = day === rangeStart || (!!rangeEnd && day === rangeEnd);
          const inRange = !!rangeStart && !!rangeLast && day >= rangeStart && day <= rangeLast;
          return (
            <View key={day} style={{ width: `${100 / 7}%`, padding: 3 }}>
              <Pressable
                disabled={past}
                onPress={() => pickDate(day)}
                accessibilityRole="button"
                accessibilityLabel={day}
                style={{
                  height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1,
                  backgroundColor: selected ? C.brand : inRange ? C.brand50 : C.white,
                  borderColor: selected ? C.brand : day === today ? C.brand : C.line,
                  opacity: past ? 0.35 : 1,
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: selected ? '700' : '500', color: selected ? C.white : inRange ? C.brand700 : C.ink2 }}>
                  {Number(day.slice(-2))}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, minHeight: 20 }}>
        <Text style={{ flex: 1, fontSize: 11.5, color: C.ink3 }}>
          {!rangeStart
            ? 'Tap a date, then tap another to block a range.'
            : !rangeEnd
              ? `${fmtBlockDate(rangeStart)} selected — tap another date for a range.`
              : `${fmtBlockDate(rangeStart)} → ${fmtBlockDate(rangeLast!)} · ${selectedDates.length} day${selectedDates.length === 1 ? '' : 's'}`}
        </Text>
        {rangeStart ? (
          <Pressable onPress={() => { setRangeStart(null); setRangeEnd(null); setErr(null); }}>
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: C.brand700 }}>Clear</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        <TimePick value={start} onChange={setStart} />
        <Text style={{ color: C.ink3, fontSize: 12, marginTop: 10 }}>to</Text>
        <TimePick value={end} onChange={setEnd} />
      </View>
      <Text style={{ fontSize: 11.5, fontWeight: '700', color: C.ink2, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6, marginTop: 10 }}>Reason (optional)</Text>
      <TextInput style={{ borderWidth: 1, borderColor: C.line2, borderRadius: R.md, backgroundColor: C.bg, padding: 11, paddingHorizontal: 13, fontSize: 14, color: C.ink }} value={reason} onChangeText={setReason} placeholder="e.g. Appointment, travel, rest" placeholderTextColor={C.ink3} />
      {err ? (
        <View style={{ backgroundColor: C.redBg, borderRadius: 10, padding: 10, marginTop: 10 }}>
          <Text style={{ color: C.red, fontSize: 13 }}>{err}</Text>
        </View>
      ) : null}
      <Btn
        label={busy ? 'Blocking…' : selectedDates.length > 1 ? `Block ${selectedDates.length} days` : 'Block this time'}
        variant="p"
        size="sm"
        block
        disabled={!rangeStart || busy}
        style={{ marginTop: 12 }}
        onPress={() => void submit()}
      />
    </Card>
  );
}

function TimeSheet({ title, a, b, onConfirm, onClose }: { title: string; a: string; b: string; onConfirm: (s: string, e: string) => void; onClose: () => void }) {
  const [s, setS] = useState(a);
  const [e, setE] = useState(b);
  return (
    <View style={{ ...StyleSheet_overlay }}>
      <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={onClose} />
      <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: C.bg, borderTopWidth: 1, borderColor: C.line, borderTopLeftRadius: R.xl, borderTopRightRadius: R.xl, padding: 18, paddingBottom: 30 }}>
        <Text style={{ fontFamily: SERIF, fontSize: 22, color: C.ink, fontWeight: '600', marginBottom: 14 }}>{title}</Text>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <TimePick value={s} onChange={setS} />
          <Text style={{ color: C.ink3, fontSize: 12 }}>to</Text>
          <TimePick value={e} onChange={setE} />
        </View>
        <Btn label="Add break" variant="p" block style={{ marginTop: 14 }} onPress={() => onConfirm(s, e)} />
      </View>
    </View>
  );
}
const StyleSheet_overlay: import('react-native').ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 100, backgroundColor: 'rgba(28,24,21,0.45)' };
