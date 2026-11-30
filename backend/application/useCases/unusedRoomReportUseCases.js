import { UserRole } from '../../domain/entities.js';
import { AuthorizationError, DomainValidationError, NotFoundError, ConflictError } from '../../domain/errors.js';
import { getManilaTodayIso, getManilaWeekday } from '../../domain/classSchedule.js';

function formatReport(row) {
  return {
    id: row.id,
    classScheduleId: row.classScheduleId,
    requestedDate: row.requestedDate,
    reason: row.reason,
    status: row.status,
    reviewNote: row.reviewNote || null,
    reviewedAt: row.reviewedAt || null,
    createdAt: row.createdAt || null,
    subjectCode: row.subjectCode,
    section: row.section,
    dayOfWeek: row.dayOfWeek,
    startTime: row.startTime,
    endTime: row.endTime,
    facilityId: row.facilityId,
    facilityCode: row.facilityCode || null,
    facilityName: row.facilityName || 'Unspecified',
    reporterName: row.reporterName || 'Professor',
    reporterEmail: row.reporterEmail || null,
    reviewerName: row.reviewerName || null,
  };
}

export function createUnusedRoomReportUseCases({ reportRepo, classScheduleRepo, auditLogPort }) {
  function assertProfessor(actor) {
    if (!actor || actor.role !== UserRole.PROFESSOR) {
      throw new AuthorizationError('Only registered Professors may report an unused class schedule.');
    }
  }
  function assertAdmin(actor) {
    if (!actor || actor.role !== UserRole.ADMIN) {
      throw new AuthorizationError('Only System Administrators may review unused-room reports.');
    }
  }

  return {
    async submitReport(actor, payload = {}) {
      assertProfessor(actor);
      const classScheduleId = Number(payload.classScheduleId);
      const requestedDate = String(payload.requestedDate || '').trim();
      const reason = String(payload.reason || '').trim();
      if (!Number.isInteger(classScheduleId) || classScheduleId < 1) {
        throw new DomainValidationError('Select a valid recurring class schedule.');
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDate) || requestedDate < getManilaTodayIso()) {
        throw new DomainValidationError('Choose today or a future date for the unused-room report.');
      }
      const date = new Date(`${requestedDate}T12:00:00+08:00`);
      if (Number.isNaN(date.getTime()) || date.toISOString().slice(0,10) !== requestedDate) {
        throw new DomainValidationError('The requested date is invalid.');
      }
      if (reason.length < 5 || reason.length > 500) {
        throw new DomainValidationError('Please provide a reason between 5 and 500 characters.');
      }
      const schedule = await classScheduleRepo.findById(classScheduleId);
      if (!schedule) throw new NotFoundError('Recurring class schedule not found.');
      if (!schedule.facilityId) throw new DomainValidationError('This class schedule has no mapped room.');
      if (getManilaWeekday(requestedDate) !== schedule.dayOfWeek) {
        throw new DomainValidationError(`The selected date is not a ${schedule.dayOfWeek} class occurrence.`);
      }
      const existing = await reportRepo.findByScheduleAndDate(classScheduleId, requestedDate);
      if (existing && existing.status !== 'Rejected') {
        throw new ConflictError('A report for this class occurrence is already pending or approved.');
      }
      const created = await reportRepo.create({
        classScheduleId, requestedDate, reason, reporterId: actor.id, status: 'Pending',
      });
      await auditLogPort.record({
        actorUserId: actor.id, actorEmail: actor.email, actorRole: actor.role,
        action: 'UNUSED_ROOM_REPORTED', entityType: 'class_schedule_exception',
        entityId: String(created.id),
        details: `Reported ${schedule.subjectCode} (${schedule.section}) as unused on ${requestedDate}.`,
      });
      return formatReport(created);
    },

    async listMyReports(actor) {
      assertProfessor(actor);
      return (await reportRepo.listByReporterId(actor.id)).map(formatReport);
    },

    async listAdminReports(actor, status = '') {
      assertAdmin(actor);
      const rows = await reportRepo.listAll();
      const filter = String(status || '').trim();
      return rows.filter((row) => !filter || row.status === filter).map(formatReport);
    },

    async reviewReport(actor, reportId, payload = {}) {
      assertAdmin(actor);
      const id = Number(reportId);
      const existing = await reportRepo.findById(id);
      if (!existing) throw new NotFoundError('Unused-room report not found.');
      if (existing.status !== 'Pending') throw new ConflictError('This report has already been reviewed.');
      const status = String(payload.status || '').trim();
      if (!['Approved', 'Rejected'].includes(status)) {
        throw new DomainValidationError('Review status must be Approved or Rejected.');
      }
      const reviewNote = String(payload.reviewNote || '').trim();
      if (reviewNote.length > 500) throw new DomainValidationError('Review note must not exceed 500 characters.');
      if (status === 'Approved' && reviewNote.length < 5) throw new DomainValidationError('Add a short verification note before approving and releasing the room.');
      const updated = await reportRepo.updateReview(id, {
        status, reviewedBy: actor.id, reviewedAt: new Date().toISOString(),
        reviewNote: reviewNote || null,
      });
      await auditLogPort.record({
        actorUserId: actor.id, actorEmail: actor.email, actorRole: actor.role,
        action: `UNUSED_ROOM_REPORT_${status.toUpperCase()}`,
        entityType: 'class_schedule_exception', entityId: String(id),
        details: `${status} unused-room report #${id} for ${existing.requestedDate}.`,
      });
      return formatReport(updated);
    },
  };
}
