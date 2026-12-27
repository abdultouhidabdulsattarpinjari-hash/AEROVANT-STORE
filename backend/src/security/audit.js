import { newId, nowIso } from '../db.js';

export function writeAuditLog(db, {
  actorUserId = null,
  actorRole = null,
  eventType,
  resourceType = null,
  resourceId = null,
  ipAddress = null,
  userAgent = null,
  metadata = {},
}) {
  db.run(
    `INSERT INTO audit_logs (id, actor_user_id, actor_role, event_type, resource_type, resource_id, ip_address, user_agent, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId(),
      actorUserId,
      actorRole,
      eventType,
      resourceType,
      resourceId ? String(resourceId) : null,
      ipAddress,
      userAgent,
      JSON.stringify(metadata || {}),
      nowIso(),
    ]
  );
}

export function writeAdminAction(db, {
  adminUserId,
  actionType,
  targetType,
  targetId,
  previousState = null,
  newState = null,
  reason = null,
}) {
  const id = newId();
  db.run(
    `INSERT INTO admin_actions (id, admin_user_id, action_type, target_type, target_id, previous_state, new_state, reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      adminUserId,
      actionType,
      targetType,
      String(targetId),
      previousState ? JSON.stringify(previousState) : null,
      newState ? JSON.stringify(newState) : null,
      reason,
      nowIso(),
    ]
  );
  return id;
}

export function createNotification(db, { userId, type, title, body, relatedAppId = null }) {
  const id = newId();
  db.run(
    `INSERT INTO notifications (id, user_id, type, title, body, related_app_id, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    [id, userId, type, title, body, relatedAppId, nowIso()]
  );
  return id;
}
