import React, { useEffect, useMemo, useRef, useState } from "react";
import { Download, MapPin, Repeat, Trash2, X } from "lucide-react";
import type { CalendarEvent } from "./events";
import { isRecurring } from "./events";
import {
  repeatChoice,
  repeatRule,
  type EventDraft,
  type RepeatChoice,
} from "./calendarStore";
import { describeRRule, parseRRule } from "./recurrence";
import { DAY, deviceTimeZone, localZone } from "./zones";

const pad = (n: number) => String(n).padStart(2, "0");

/** Wall ms → "2026-11-26" */
function dateInput(wall: number): string {
  const d = new Date(wall);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Wall ms → "09:30" */
function timeInput(wall: number): string {
  const d = new Date(wall);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function parseDate(value: string): number | null {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) : null;
}

function parseTime(value: string): number {
  const m = value.match(/^(\d{2}):(\d{2})/);
  return m ? (+m[1]! * 60 + +m[2]!) * 60_000 : 0;
}

export interface DialogTarget {
  /** The event being edited, or undefined for a new one */
  event?: CalendarEvent;
  /** The occurrence that was clicked (its start and end) */
  start: number;
  end: number;
  allDay: boolean;
}

interface Props {
  target: DialogTarget;
  onSave(draft: EventDraft): void;
  onDelete?(scope: "occurrence" | "series"): void;
  onExport?(): void;
  onClose(): void;
}

export function EventDialog({
  target,
  onSave,
  onDelete,
  onExport,
  onClose,
}: Props) {
  const { event } = target;
  const titleRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(event?.title ?? "");
  const [allDay, setAllDay] = useState(target.allDay);
  // Times show on this device's clock
  const startWall = target.allDay
    ? target.start
    : localZone.toWall(target.start);
  const endWall = target.allDay
    ? target.end - DAY
    : localZone.toWall(target.end);
  const [startDate, setStartDate] = useState(dateInput(startWall));
  const [startTime, setStartTime] = useState(
    target.allDay ? "09:00" : timeInput(startWall),
  );
  const [endDate, setEndDate] = useState(dateInput(endWall));
  const [endTime, setEndTime] = useState(
    target.allDay ? "10:00" : timeInput(endWall),
  );
  const [location, setLocation] = useState(event?.location ?? "");
  const [notes, setNotes] = useState(event?.notes ?? "");
  const initialRepeat = repeatChoice(event?.rrule);
  const [repeat, setRepeat] = useState<RepeatChoice | "custom">(initialRepeat);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const customText = useMemo(() => {
    const rule = event?.rrule ? parseRRule(event.rrule) : null;
    return rule ? describeRRule(rule) : "";
  }, [event?.rrule]);

  useEffect(() => {
    titleRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const sd = parseDate(startDate);
  const ed = parseDate(endDate);
  let start = 0;
  let end = 0;
  if (sd !== null && ed !== null) {
    if (allDay) {
      start = sd;
      end = Math.max(ed, sd) + DAY;
    } else {
      start = localZone.toUtc(sd + parseTime(startTime));
      end = localZone.toUtc(ed + parseTime(endTime));
    }
  }
  const invalid = sd === null || ed === null || end < start;

  const save = () => {
    if (invalid) return;
    const rrule =
      repeat === "custom" ? event?.rrule : repeatRule(repeat as RepeatChoice);
    onSave({
      title: title.trim(),
      allDay,
      start,
      end,
      location: location.trim(),
      notes,
      rrule,
      tzid: event?.tzid,
    });
  };

  // Changing the start moves the end with it, like other calendars
  const moveStart = (date: string, time: string) => {
    const nsd = parseDate(date);
    if (nsd !== null && sd !== null && ed !== null) {
      const oldStart = sd + (allDay ? 0 : parseTime(startTime));
      const oldEnd = ed + (allDay ? 0 : parseTime(endTime));
      const newStart = nsd + (allDay ? 0 : parseTime(time));
      const newEnd = newStart + Math.max(0, oldEnd - oldStart);
      setEndDate(dateInput(newEnd));
      if (!allDay) setEndTime(timeInput(newEnd));
    }
    setStartDate(date);
    setStartTime(time);
  };

  const series = event && isRecurring(event);

  return (
    <div
      className="cal-dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        className="cal-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={event ? "Edit event" : "New event"}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="cal-dialog-head">
          <h2>{event ? "Edit event" : "New event"}</h2>
          <div className="cal-dialog-head-actions">
            {onExport && (
              <button
                type="button"
                className="cal-icon-btn"
                onClick={onExport}
                title="Export this event (.ics)"
                aria-label="Export this event as .ics"
              >
                <Download size={18} />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                className="cal-icon-btn"
                onClick={() =>
                  series ? setConfirmDelete(true) : onDelete("series")
                }
                title="Delete event"
                aria-label="Delete event"
              >
                <Trash2 size={18} />
              </button>
            )}
            <button
              type="button"
              className="cal-icon-btn"
              onClick={onClose}
              title="Close"
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {confirmDelete && onDelete && (
          <div
            className="cal-delete-choice"
            role="group"
            aria-label="Delete a repeating event"
          >
            <span>This event repeats.</span>
            <button type="button" onClick={() => onDelete("occurrence")}>
              Delete this one
            </button>
            <button
              type="button"
              className="is-danger"
              onClick={() => onDelete("series")}
            >
              Delete all
            </button>
          </div>
        )}

        <input
          ref={titleRef}
          className="cal-title-input"
          placeholder="Add title"
          aria-label="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        <label className="cal-check">
          <input
            type="checkbox"
            checked={allDay}
            onChange={(e) => setAllDay(e.target.checked)}
          />
          All day
        </label>

        <div className="cal-when">
          <span className="cal-when-label">Starts</span>
          <input
            type="date"
            aria-label="Start date"
            value={startDate}
            onChange={(e) => moveStart(e.target.value, startTime)}
          />
          {!allDay && (
            <input
              type="time"
              aria-label="Start time"
              value={startTime}
              onChange={(e) => moveStart(startDate, e.target.value)}
            />
          )}
          <span className="cal-when-label">Ends</span>
          <input
            type="date"
            aria-label="End date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
          {!allDay && (
            <input
              type="time"
              aria-label="End time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
            />
          )}
        </div>
        {invalid && (
          <p className="cal-error">The event ends before it starts.</p>
        )}

        <label className="cal-field">
          <Repeat size={16} aria-hidden />
          <select
            aria-label="Repeat"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value as RepeatChoice)}
          >
            <option value="none">Does not repeat</option>
            <option value="daily">Every day</option>
            <option value="weekly">Every week</option>
            <option value="monthly">Every month</option>
            <option value="yearly">Every year</option>
            {initialRepeat === "custom" && (
              <option value="custom">{customText}</option>
            )}
          </select>
        </label>
        {series && event?.tzid && event.tzid !== deviceTimeZone() && (
          <p className="cal-hint">
            Repeats on {event.tzid.replace(/_/g, " ")} time.
          </p>
        )}

        <label className="cal-field">
          <MapPin size={16} aria-hidden />
          <input
            placeholder="Add location"
            aria-label="Location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          />
        </label>

        <textarea
          className="cal-notes"
          placeholder="Add notes"
          aria-label="Notes"
          rows={4}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />

        {series && (
          <p className="cal-hint">
            Changes apply to every event in the series.
          </p>
        )}

        <div className="cal-dialog-foot">
          <button type="button" className="cal-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="cal-btn is-primary"
            disabled={invalid}
          >
            Save
          </button>
        </div>
      </form>
    </div>
  );
}
