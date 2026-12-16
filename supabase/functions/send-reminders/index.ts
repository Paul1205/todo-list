// The send-reminders edge function: see handler.ts.
import { handleReminders } from './handler.ts';

Deno.serve((request) => handleReminders(request));
