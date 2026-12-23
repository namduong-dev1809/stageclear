// StageClear's page actions. Business rules live in js/app.js and js/checks.js; this only wraps them.
import { App } from "./js/app.js";

const num = (description, extra = {}) => ({ type: "number", description, ...extra });

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_event_plan",
      description: "Read the show plan on this page: date, weekday, start and end, front-of-house level target, each gear line with its AC amps per unit and venue circuit, inputs and monitor mixes needed, rentals, the plan version and the last check. Private fields (contacts, fees, hotel) are never included. Call it first in each turn that needs the plan: the visitor can also change it on the page.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getPlan(),
    });
    actions.register({
      name: "run_checks",
      description: "Run StageClear's own checks: circuit load in amps vs breaker x 80%, mixer inputs/phantom/monitor sends, a conservative sound estimate at the venue's property line vs the stricter of city and permit limits, and the sound cut-off. Pass exactly the numbers each partner told you, so this page can re-check them against that partner's own published file; a mismatch comes back under claimsBlocked and that check is not all clear. Gear no circuit can carry comes back under gearRefused. Leave out anything a partner did not say. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: {
          venue: {
            type: "object", additionalProperties: false, description: "What Cedar Yard said.",
            properties: {
              supplyVolts: num("Supply voltage in volts.", { minimum: 90, maximum: 260 }),
              maxLoadPercent: num("Max planned load as a percent of each breaker.", { minimum: 1, maximum: 100 }),
              circuits: {
                type: "array", maxItems: 12, description: "Each circuit with its breaker rating.",
                items: { type: "object", additionalProperties: false, required: ["id", "breakerAmps"], properties: { id: { type: "string", maxLength: 4 }, breakerAmps: num("Breaker rating in amps.", { minimum: 1, maximum: 100 }) } },
              },
              consoleInputs: { type: "integer", minimum: 1, maximum: 128, description: "House mixer inputs." },
              permitLimitDbA: num("The venue permit's sound limit in dBA.", { minimum: 40, maximum: 120 }),
              propertyLineM: num("Distance from stage to the property line in metres.", { minimum: 1, maximum: 2000 }),
            },
          },
          city: {
            type: "object", additionalProperties: false, description: "What Austin Sound Rules said for this show's weekday.",
            properties: {
              limitDbA: num("Sound limit in dBA.", { minimum: 40, maximum: 120 }),
              endsAt: { type: "string", maxLength: 10, description: "Latest time for amplified sound, HH:MM (24-hour; 00:00 for midnight)." },
            },
          },
          rental: {
            type: "array", maxItems: 8, description: "Items Lone Star Backline offered, with what it said about them.",
            items: {
              type: "object", additionalProperties: false, required: ["itemId"],
              properties: {
                itemId: { type: "string", maxLength: 40, description: "The rental's item id." },
                ampsEach: num("AC amps per unit the rental gave.", { minimum: 0, maximum: 100 }),
                claim: { type: "string", maxLength: 200, description: "Any claim the rental made about power or compatibility, quoted." },
              },
            },
          },
        },
      },
      execute: (args) => App.page.runChecks(args),
    });
    actions.register({
      name: "apply_fix",
      description: "Propose changes to the plan. The browser shows the visitor the list and nothing changes until they press the button, so do not ask in chat first. Use it only when the visitor asked for fixes; when they asked what fails, only report. Put every change in one call. Types: apply_rebalance (move gear to the circuits the checks suggest), move (gearId + circuit), set_foh_level (dba), set_end (time HH:MM), use_rental (itemId from Lone Star Backline; StageClear takes the amps from the rental's own published catalog and refuses gear that no venue circuit can carry; add gearId only to swap the rental on that gear line), remove_rental (itemId). The visitor can undo it on the page. Run website_run_checks again afterwards.",
      // The page can undo a fix, but "irreversible" is the only effect the runtime confirms
      // with the visitor first. As "write", a real model changed the plan unasked.
      effect: "irreversible",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["fixes"],
        properties: {
          fixes: {
            type: "array", minItems: 1, maxItems: 8, description: "Every change to make, in order. Put use_rental before apply_rebalance.",
            items: {
              type: "object", additionalProperties: false, required: ["type"],
              properties: {
                type: { type: "string", enum: ["apply_rebalance", "move", "set_foh_level", "set_end", "use_rental", "remove_rental"] },
                gearId: { type: "string", maxLength: 40 },
                circuit: { type: "string", maxLength: 4 },
                dba: { type: "number", minimum: 60, maximum: 115 },
                time: { type: "string", maxLength: 5, description: "HH:MM, 24-hour." },
                itemId: { type: "string", maxLength: 40 },
              },
            },
          },
        },
      },
      execute: (args) => App.page.applyFixes(args.fixes),
    });
    actions.register({
      name: "lock_advancing_sheet",
      description: "Lock the advancing sheet for this show. Only after website_run_checks says allClear on the current version, and, when the plan rents gear, after Lone Star Backline returned a reservation reference (LSB-...). In the turn you call it, first call website_get_event_plan for the current version. The browser asks the visitor to confirm.",
      effect: "irreversible",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["expectedVersion"],
        properties: {
          expectedVersion: { type: "integer", minimum: 0, description: "The version from website_get_event_plan in this turn." },
          rentalReference: { type: "string", maxLength: 12, description: "Lone Star Backline's reservation reference, when the plan rents gear." },
        },
      },
      execute: (args) => App.page.lockSheet(args),
    });
  }
}

export const registerActions = SiteActions.registerActions;
