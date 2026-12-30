# LoadLight for ChatGPT, Dot and Claude

Connect your cloud tasks to chat. Guest lists stay in the browser.

1. Sign in at https://loadlight.vercel.app first.
2. In ChatGPT's custom app or plugin builder, add an MCP server named LoadLight at `https://loadlight.vercel.app/api/mcp`. Select OAuth with dynamic client registration. If manually configuring a public client use `loadlight-chatgpt` with no secret. For Claude Desktop, add the same URL under Connectors as a custom connector with OAuth and automatic registration, or use public client `loadlight-claude` without a secret. Claude redirects only to `https://claude.ai/api/mcp/auth_callback`. Disconnecting in LoadLight revokes both providers.
3. Review the LoadLight account, select Allow access and enable the connector in chat. Your plan and workspace must support custom connectors and writes.

Try “List my LoadLight tasks”, “Add 30 minutes of reading due tomorrow at 17:00 Vienna time” and “Complete the reading task I just added”. If several tasks match, identify the right one before confirming. You can also ask to remove an active task, including a repeating task. Removed tasks are archived and can be restored from Tasks → Removed tasks. Use complete_recurring_task for repeats and complete_task for one-time tasks.

Access lasts up to 30 days. Revoke all grants at https://loadlight.vercel.app/connect. Disconnecting cannot erase data already shared in chat.

## Server

Apply `supabase/connector.sql` in the same project as `supabase/MIGRATIONS.sql`. Reapply it before deploying changes to connector operations. The app uses the existing Supabase URL and publishable key. No service role key is required. OAuth has a single fixed ChatGPT client and callback, PKCE S256, one-use codes, rotating refresh tokens, and a single tasks permission. Only hashed credentials are stored in the private schema.

The REST alternative uses the same connector bearer token. Do not copy tokens into chat. At `/api/v1/tasks` use GET with optional offset (100 active tasks per page), POST with JSON `{"name":"Read","estimated_minutes":30,"deadline":"2027-01-15T17:00:00+01:00"}` (only name required), or PATCH with `{"id":"<task UUID>"}` to complete. Creation is not idempotent.

[ChatGPT setup](https://developers.openai.com/plugins/deploy/connect-chatgpt) · [OAuth contract](https://developers.openai.com/plugins/build/auth)

## Todoist transfers

Refresh the custom server in ChatGPT after deployment. Use `preview_todoist_import` before `import_todoist_tasks`. Both accept a `tasks` array with 1–50 entries. Each entry requires a name and a stable string `todoist_id`. Check the status of each result. Import skips duplicate IDs for the same account, including completed and archived tasks. No tool writes to Todoist.

Map the Todoist due date to `start_date` and only an explicit deadline to `deadline`. Convert timed values to the intended local clock before sending them. Send dates without times as YYYY-MM-DD. Map API priorities to 5 minus the Todoist numeric value. Description becomes notes. Labels, project and section names and IDs, parent ID and repeat text stay in `import_details`. These fields are connector metadata. Parent links resolve by source ID even when parents arrive later.

Pass the original Todoist repeat text in `repeat_rule`. Preview and import derive the cadence from this text. Unknown patterns return `unsupported_repeat`. The current scheduled occurrence stays in place. Subsequent occurrences use the fixed weekday, day of month, annual date or interval and respect inclusive end dates. An explicit rule time overrides a moved occurrence’s time on the next repeat. When the rule has no time, the current time carries forward. Preview shows the next date assuming on-time completion and the current timed reminder events. No alerts are sent by preview.

## Updating imported schedules

Refresh the connector tools. Match active tasks by Todoist ID, then call `preview_todoist_sync` with `time_zone` (an IANA name) and `schedules` (1–50 entries). Each entry needs `todoist_id`, raw Todoist `due_date` and the exact LoadLight `expected_start` from list_tasks. Use null for an absent schedule only after verifying absence. Offset times convert once to the chosen local clock. Floating times and calendar dates stay as entered. LoadLight encodes local clock values with a UTC suffix.

With approval, send only ready entries unchanged to `sync_todoist_tasks`. Review conflicts by reading both sources again. The operation only updates start_date. It skips missing or inactive tasks, rejects duplicate IDs, and keeps recurring anchors when the incoming date is empty. It never writes to Todoist.

## Task reminders

Refresh the tools in ChatGPT or Dot. Use `reminder_minutes` on add_task or set_task_reminder with the active task UUID. Set 1–10,080 minutes before timed starts and deadlines, 0 for off, or null for device defaults. Check list_tasks for the saved override. Reminders require a registered device.

The first page of list_tasks includes daily_workload across the full active list. Pass time_zone as an IANA zone. The default uses the device zone when unambiguous and UTC otherwise. This read-only summary counts tasks scheduled today and tasks due today or overdue once, excluding inbox and snoozed work. Missing estimates count as 30 minutes. The profile's Chill, Average and Beast thresholds are 120, 240 and 360 minutes respectively.

## Rescheduling in Dot

Use `list_tasks` to identify one active task. Pass its UUID and copy both timestamps into `expected_start` and `expected_deadline`, including nulls. Call `reschedule_task` with only the fields the user wants changed. For example, use `"start_date":"2030-01-04T09:30"` to move the scheduled start while keeping the deadline. Use local clock values without an offset. Date-only deadlines run to the end of that day. Null clears a field. A repeating task must retain a date. A conflict requires another read and confirmation. Repeat rules and reminders stay attached. Todoist stays unchanged.

## Completing a repeat in Dot

Read the current occurrence with `list_tasks`. Pass its ID, both timestamps as `expected_start` and `expected_deadline` (including nulls), and the user's IANA `time_zone` to `complete_recurring_task`. The server records the completion and creates the next occurrence in one transaction. The new ID keeps the reminder, recurrence, task details and Todoist source ID. An expired repeat ends with a null next ID. No changes go to Todoist.

Retry only with the same original ID. An already completed ID returns `already_completed`. Never complete a future occurrence to log a past one that was manually moved. Refresh the tools in ChatGPT after deployment.

## Live task refresh

Apply `supabase/task-refresh.sql` after the connector schema. Each task change replaces a private, per-account revision. Supabase Realtime publishes the marker only. Signed-in workspaces reload tasks on a change and check the revision on reconnect, on return to the app and every 30 seconds while visible. Run `scripts/test-task-refresh.sql` to test the trigger and access rules in a rolled-back transaction.
