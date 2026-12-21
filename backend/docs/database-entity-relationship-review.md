# Database entity relationship review

Review date: 2026-12-21

This is a schema and code review only. No database connection, collection rename, backfill, or migration was run.

## Current model inventory

The application currently has two overlapping Mongoose model directories: `backend/models` is used by the main `/api` routes; `backend/src/database/models` contains additional schemas used by some `/api/v1` code and controllers. The same model names are declared with different fields and, in a few cases, different MongoDB collection names. The runtime model selected for a shared name can therefore depend on which module registers it first.

| Required entity | Current implementation | Relationship / review |
| --- | --- | --- |
| `users` | Active `User` model, explicit `users` collection | Authentication, roles, reporting manager, department string, skills, working hours, status. `organizationId` is added by the shared scope plugin. |
| `organizations` | `src/database/models/Organization.js` | Schema exists, but no active organization setup or lifecycle route was found. Tenant scope refers to this model by name. |
| `departments` | `src/database/models/Department.js` | Schema exists but Admin department CRUD currently stores department objects inside `settings.departments`. |
| `employeeProfiles` | `src/database/models/EmployeeProfile.js`, collection is `employee_profiles` | Schema exists but employee routes read/write profile fields on `users`; no active profile persistence found. |
| `projects` | Active `Project` model, collection `projects`; alternate schema at `src/database/models/Project.js` | Active project members are an embedded array of User references. Alternate schema has different field names and a required sprint rule not present in active code. |
| `projectMembers` | `ProjectMember` schema exists as collection `project_members` | No active use found. Current membership is embedded in `projects.members`. |
| `epics` | Stored in `tasks` as `type: epic` | `Task.parentTaskId` forms the hierarchy. No separate Epic collection is used. |
| `workItems` | Active `Task` model uses collection `tasks`; an alternate `Issue` model uses collection `issues` | Main task/story/epic routes use `Task`. `/api/v1/issues` also uses `Task`; a sprint controller additionally imports the separate `Issue` model for a count. This split needs resolution before consolidation. |
| `sprints` | Active `Sprint` model uses `sprints`; alternate Sprint schema also declares `sprints` | Both schemas have materially different fields/defaults. Keep one registered canonical schema before any model activation or migration. |
| `sprintHistory` | Embedded in `sprints` as planned scope, scope changes, closure snapshot and retrospective | No separate history collection is needed for current behavior; snapshots preserve sprint history in place. |
| `timeLogs` | Embedded in `tasks.workLogs` and `bugs.timeLogs`; alternate `WorkLog` schema uses `work_logs` | Current reporting reads embedded logs. A separate `work_logs` collection is not the active source of truth. |
| `comments` | Embedded in `tasks.comments`; Bug history is embedded in `bugs.history` | No general comments collection is active. |
| `attachments` | Embedded metadata in Task and Bug documents; file bytes are external (Cloudinary) | No general attachments collection is active. |
| `dependencies` | Task dependency field and parent references are stored on Task documents | No separate dependency collection is active. |
| `bugs` | Active `Bug` model uses `bugs` | Bug references Project, Task/Story/Epic-as-Task, Sprint, and User records. Bugs are not currently unified into `tasks`. |
| `notifications` | Active model uses `notifications` with `userId` / `read`; alternate schema uses same collection with `recipientId` / `isRead` | The field shapes conflict. The active notification service and UI use the first shape. |
| `auditLogs` | Active model uses Mongoose default collection `auditlogs`; alternate schema explicitly uses `audit_logs` | The fields and collection names conflict. Active audit controller uses `backend/models/AuditLog.js`. |
| `organizationSettings` | Active `Setting` model uses default collection `settings` and embeds organization profile, departments, schedules and security | Settings are not stored in a separate `organization_settings` collection. |
| `retrospectives` | Embedded in `sprints.retrospective` | Sprint close and retrospective routes use the embedded field; no separate collection is active. |

Other active collections include `bugs`, `leaves`, `progress_logs`, and `emailnotifications`. These support existing Bug, leave, standup/progress, and email delivery workflows.

## Relationship diagram

The diagram below represents the proposed logical target shape. Dashed edges are join or history records. It is not a statement that these are the current physical collections.

```mermaid
erDiagram
  ORGANIZATIONS ||--o{ USERS : contains
  ORGANIZATIONS ||--o{ DEPARTMENTS : defines
  ORGANIZATIONS ||--o{ PROJECTS : owns
  ORGANIZATIONS ||--|| ORGANIZATION_SETTINGS : configures
  USERS ||--o| EMPLOYEE_PROFILES : extends
  DEPARTMENTS ||--o{ EMPLOYEE_PROFILES : groups
  PROJECTS ||--o{ PROJECT_MEMBERS : has
  USERS ||--o{ PROJECT_MEMBERS : joins
  PROJECTS ||--o{ WORK_ITEMS : contains
  WORK_ITEMS ||--o{ WORK_ITEMS : parent_of
  SPRINTS ||--o{ WORK_ITEMS : schedules
  WORK_ITEMS ||--o{ DEPENDENCIES : source
  WORK_ITEMS ||--o{ DEPENDENCIES : target
  WORK_ITEMS ||--o{ TIME_LOGS : records
  USERS ||--o{ TIME_LOGS : logs
  WORK_ITEMS ||--o{ COMMENTS : discusses
  WORK_ITEMS ||--o{ ATTACHMENTS : supports
  SPRINTS ||--o{ SPRINT_HISTORY : snapshots
  SPRINTS ||--o| RETROSPECTIVES : reviews
  USERS ||--o{ NOTIFICATIONS : receives
  USERS ||--o{ AUDIT_LOGS : performs
```

## Relationship and integrity gaps

1. The active tenant scope adds `organizationId` references, but organization creation and tenant assignment are not part of the active application flow reviewed here. Existing users and records can have a missing/null tenant ID.
2. Department, employee profile, and organization settings concepts are partly embedded or duplicated in User/Setting rather than consistently normalized.
3. The Task and Issue schemas represent overlapping work item models. The Sprint controller's `Issue.countDocuments()` can count a different collection from the Task-backed issue routes.
4. `EmployeeProfile`, `ProjectMember`, and `WorkLog` are defined but are not used by the main business routes found in this review.
5. Duplicate `Notification`, `AuditLog`, `Project`, and `Sprint` model definitions can create registration-order and collection-shape hazards.
6. Bug, Task, Sprint, Project, User and time-log links are mostly Mongoose ObjectId references or embedded subdocuments. Mongoose references do not enforce foreign-key integrity; service validation and indexes must remain responsible for cross-document consistency.
7. Some logical IDs are stored as strings (`taskId`, `bugId`, project `key`) while joins should use immutable Mongo ObjectIds. Keep these human-readable IDs unique within the intended organization/project scope.

## Recommended migration preparation

Before choosing the proposed unified `workItems` layout, inspect collection names and document counts in the connected MongoDB environment, and compare sample shapes for duplicate collections (`auditlogs`/`audit_logs`, `tasks`/`issues`, embedded/standalone work logs, and the two notification shapes). Then choose one canonical model directory and field vocabulary, define tenant backfill rules, and write a dry-run mapping with duplicate/orphan reports. Only after that review should a reversible backup-backed migration be proposed. No consolidation or collection rename is recommended from code inspection alone.
