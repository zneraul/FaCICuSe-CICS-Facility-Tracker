import test from 'node:test';
import assert from 'node:assert/strict';
import { createUnusedRoomReportUseCases } from './unusedRoomReportUseCases.js';
import { AuthorizationError, DomainValidationError } from '../../domain/errors.js';
import { getManilaTodayIso, getManilaWeekday } from '../../domain/classSchedule.js';

function nextMonday() {
  const today = getManilaTodayIso();
  for (let offset = 1; offset <= 7; offset += 1) {
    const [year, month, day] = today.split('-').map(Number);
    const candidate = new Date(Date.UTC(year, month - 1, day + offset)).toISOString().slice(0, 10);
    if (getManilaWeekday(candidate) === 'Monday') return candidate;
  }
  throw new Error('Could not calculate next Monday.');
}

function createFixture() {
  const schedule = {
    id: 12, section: 'IT-3106', subjectCode: 'IT 314', dayOfWeek: 'Monday',
    startTime: '08:00', endTime: '09:00', facilityId: 4, facilityName: 'Room 105',
  };
  let saved = null;
  const auditEntries = [];
  const reportRepo = {
    async findByScheduleAndDate() { return saved && saved.status !== 'Rejected' ? saved : null; },
    async create(data) { saved = { ...data, id: 3, createdAt: new Date().toISOString(), subjectCode: schedule.subjectCode, section: schedule.section, dayOfWeek: schedule.dayOfWeek, startTime: schedule.startTime, endTime: schedule.endTime, facilityId: schedule.facilityId, facilityName: schedule.facilityName, reporterName: 'Professor A' }; return saved; },
    async listByReporterId() { return saved ? [saved] : []; },
    async listAll() { return saved ? [saved] : []; },
    async findById() { return saved; },
    async updateReview(_id, data) { saved = { ...saved, ...data }; return saved; },
  };
  const useCases = createUnusedRoomReportUseCases({
    reportRepo,
    classScheduleRepo: { async findById() { return schedule; } },
    auditLogPort: { async record(entry) { auditEntries.push(entry); } },
  });
  return { useCases, reportRepo, auditEntries, schedule };
}

test('only registered Professors can submit unused-room reports', async () => {
  const { useCases } = createFixture();
  await assert.rejects(
    useCases.submitReport({ id: 5, role: 'student' }, { classScheduleId: 12, requestedDate: nextMonday(), reason: 'No in-person class.' }),
    AuthorizationError
  );
});

test('Professor report is pending and does not modify recurring schedule', async () => {
  const { useCases, schedule } = createFixture();
  const date = nextMonday();
  const result = await useCases.submitReport(
    { id: 5, email: 'professor@example.edu', role: 'professor' },
    { classScheduleId: 12, requestedDate: date, reason: 'Class will be conducted online.' }
  );
  assert.equal(result.status, 'Pending');
  assert.equal(result.requestedDate, date);
  assert.equal(schedule.dayOfWeek, 'Monday');
  assert.equal(schedule.startTime, '08:00');
});

test('Admin must provide verification note to approve and release an occurrence', async () => {
  const { useCases } = createFixture();
  const date = nextMonday();
  await useCases.submitReport(
    { id: 5, email: 'professor@example.edu', role: 'professor' },
    { classScheduleId: 12, requestedDate: date, reason: 'Class will be conducted online.' }
  );
  await assert.rejects(
    useCases.reviewReport({ id: 1, email: 'admin@example.edu', role: 'admin' }, 3, { status: 'Approved' }),
    DomainValidationError
  );
  const approved = await useCases.reviewReport(
    { id: 1, email: 'admin@example.edu', role: 'admin' },
    3,
    { status: 'Approved', reviewNote: 'Confirmed with the professor.' }
  );
  assert.equal(approved.status, 'Approved');
  assert.equal(approved.reviewNote, 'Confirmed with the professor.');
});
