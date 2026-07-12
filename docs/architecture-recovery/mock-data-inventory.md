# Mock Data Inventory

All remaining mock business data lives in `app/src/console/consoleData.js` (plus two
inline hardcodes). Disposition per export:

| Export | Consumer(s) | Disposition |
|--------|-------------|-------------|
| AG | Inspector.jsx, CanvasModule.jsx | Reference data (roles, scopes, colors) EXCEPT `status` field = mock. Status goes live (Task 6). |
| EDGES, NODE_POS, NODE_BORDERS, RAIL_DEF, MODULE_TITLES | canvas / rail | Pure UI constants. KEEP. |
| VAULT_ZONES | MemoryModule.jsx | `count` / `latest` fields = mock. Strip (Task 7). |
| BOT_CARDS | BotsModule.jsx | `status` / `cost` fields = mock; rates = config reference. Rebind (Task 5). |
| COST_LANES | CostsModule.jsx fallback | Mock. Delete, empty state (Task 5). |
| OTHER_MAP | ConsoleShell.jsx chats / files | `chats.rows` / `files.rows` = mock; `settings` entry = dead. Delete rows, keep hints inline (Task 6). |
| DEFAULT_LOG_TAIL | Inspector.jsx fallback | Mock. Delete, empty state (Task 6). |
| Inspector envelope section | Inspector.jsx:42-49 | Hardcoded fake filename. Remove (Task 6). |
| MemoryModule ACL audit body | MemoryModule.jsx:29-31 | Fake violation stats. Replace with static rule text (Task 7). |

## Known Gap

MemoryModule vault-zone note counts have NO live IPC source. Adding a new IPC channel
is out of scope for this recovery. The fake counts and timestamps get removed and
replaced by static ACL reference data (spec deviation 5).
