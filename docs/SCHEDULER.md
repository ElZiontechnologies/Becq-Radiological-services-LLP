# Scheduler module

For developers of the other BECQ QA Manager modules: how the Scheduler works and how to read or send its data.

## How a visit is booked

1. The office (ACCOUNTS role; also ADMIN, TECHNICAL_MANAGER) calls the hospital, agrees a date and books the visit in
   **Scheduler → + Schedule visit**, which opens the booking form in a popup card over the calendar. Everything happens there:
   - **New visit:** choose the client and machines and the date. The service request is made with the Service module's own
     rules (the same checks as `POST /api/requests`), in the same transaction as the visit.
   - **Waiting request:** book a request someone already raised in Service.
2. Admin or the Technical Manager assign the engineer from **Staff Management**. Only then does the Scheduler tell the
   Service module, through its documented hooks (`markScheduled`, `markRescheduled`), that the request is Scheduled
   (date + engineer). The engineer's visit task is created at the same time.
3. If the hospital asks for another date, the office moves the visit in the Scheduler. An assigned engineer keeps the visit
   and their task moves with it.
4. If the hospital calls the visit off, the office cancels it (Scheduling History → **Cancel**, or **Cancel visit** on the visit) with a
   reason of at least 10 characters. The visit stays in the history and the request waits to be booked again. If an engineer
   was assigned, Service is told through `markUnscheduled` and Staff Management cancels the task. The service request itself
   is cancelled only in Service.

The Scheduler owns `visit`, `visit_history` and `visit_machine` (migrations `V8__create_visits.sql`, `V9__cancel_visits.sql`,
`V51__visit_machines.sql`). It never updates another module's tables.

## One request over several visits

A visit covers the machines picked for it, so a job can be split over several days: one request, one visit a day.
`visit_machine` holds which lines of the request (`service_request_item`) each visit covers; a line is on at most one
open visit (`open = TRUE`). A cancelled visit keeps its rows with `open = FALSE`, and its machines wait for a visit again.

- Service keeps one date and engineer per request. The Scheduler tells it, through its hooks, those of the earliest open
  visit that has an engineer, while the request is NEW or SCHEDULED. Once work has started, Service is left alone.
- A visit can be moved, cancelled or given an engineer until work starts on one of its own machines. Work on another day's
  machines does not lock it.
It reads clients, machines and requests to show them.

## API

All under `/api/scheduler`, all need a session. Errors are `{"error", "field"?}` like the CRM modules.

| Endpoint | Who | What |
|---|---|---|
| `GET /visits?from&to&engineerId` | ADMIN, TM, ACCOUNTS, ENGINEER | Calendar, at most 62 days. `engineerId=0`: visits without an engineer. Engineers get only their own |
| `GET /visits/{id}` | same | One visit with its history, `canChange`, `canAssign` |
| `GET /history?q` | same | Every visit, newest first |
| `GET /requests/{requestId}/visit` | anyone signed in | `{"visit": {...}, "visits": [...]}`: the first open visit (null when none) and every open visit, earliest first. For Service, Client Dashboard, QA & Reports |
| `GET /requests/{requestId}/machines` | ADMIN, TM, ACCOUNTS | The request's machines with `free`, `finished` and `visitDate` (the open visit a machine is on), for picking a visit's machines |
| `GET /options?requestId` | ADMIN, TM, ACCOUNTS | Requests with machines still waiting for a visit (`machines` counts those), and `canRequest`: whether the user may raise a new request |
| `POST /visits` | ADMIN, TM, ACCOUNTS | Book: `{requestId, equipmentIds?, visitDate}` (`equipmentIds`: which of the request's machines this visit covers; none means every machine still waiting) or `{clientId, equipmentIds, serviceType, priority, notes, visitDate}`. The second raises a request, so only the roles Service allows to do that (`Access.REQUEST_EDIT`: ADMIN, ACCOUNTS); a TM books waiting requests |
| `PUT /visits/{id}` | ADMIN, TM, ACCOUNTS | Move: `{visitDate, version, reason, acknowledge}` |
| `POST /visits/{id}/cancel` | ADMIN, TM, ACCOUNTS | Cancel: `{version, reason}`. History rows carry `canCancel`, `cancelledAt`, `cancelReason` |
| `GET /engineers` | ADMIN, TM | Active engineers, for Staff Management's assign form |
| `PUT /visits/{id}/engineer` | ADMIN, TM | Assign or change: `{engineerId, version, reason, acknowledge}` |
| `GET /renewals?days=30\|60\|90` | ADMIN, TM, ACCOUNTS | Machines due, by city, with any open request and its visit. A machine never tested has no due date and is listed in every window |

Every visit row carries `state`, worked out from the request and its machines in Service (never written by the
Scheduler): `BOOKED` (ahead), `MISSED` (the date passed and no work started), `STARTED` (work started, nothing finished),
`PARTLY_DONE` (some machines reported or marked not tested, not all reported), `DONE` (every machine reported),
`CANCELLED` (this visit was called off) or `REQUEST_CANCELLED`; and `machinesReported`.

`version` comes from the visit; a page opened before someone else's change gets 409. `acknowledge: true` accepts a
certificate warning (409 with `field: "acknowledge"` until then).

## For Staff Management

- Your assign screen calls `PUT /api/scheduler/visits/{id}/engineer` (or `SchedulerService.assignEngineer`). Visits waiting for
  an engineer: `GET /api/scheduler/visits?from&to&engineerId=0`. The Scheduler links to `#staff-management?visit={id}`.
- Implement `scheduler.StaffGateway` as a bean: `upsertVisitTask` (create or move the visit task; never a second task for one
  visit, never touch its status), `cancelVisitTask` (the visit was cancelled; do nothing if it has no task), `certificateWarnings` (plain sentences, empty when all is valid) and, optionally, `workStatuses` (the engineer's status per visit: NOT_STARTED, IN_PROGRESS, ON_HOLD or COMPLETED; shown in the Work status column of Scheduling History). `staff.VisitTaskGateway` does this
  (V52 adds `work_task.visit_id`, one task per visit): the engineer's staff record gets a QA visit task due on the visit
  date, the task moves with the visit and goes when the visit is cancelled (a completed task stays), an expired RSO
  certificate or an overdue TLD exchange asks for acknowledgement, and the task's status (Not started, In progress,
  Completed) shows as Work status. An engineer without an active staff record gets no task.

## For QA & Reports

Find the visit a machine is booked on through `visit_machine`, not through `visit.request_id`: a request can have
several open visits, one for each day. `reports.VisitLink` does this.

```sql
JOIN visit_machine vm ON vm.request_item_id = i.id AND vm.open
JOIN visit v ON v.id = vm.visit_id
```

`GET /api/scheduler/visits/{id}` lists a visit's machines in `machineList`.

## For Service

A booked request stays NEW until an engineer is assigned. To show the booked date before that, read
`GET /api/scheduler/requests/{id}/visit`.
