import { z } from 'zod'

import { createPlan } from '$lib/plan-defaults'
import { removePlanItem, upsertPlanItem } from '$lib/plan-items'
import { projectPlan } from '$lib/plan-projection'
import {
  PLAN_LIST_KEYS,
  expenseSchema,
  incomeSchema,
  portfolioSchema,
  profileFieldsSchema,
  profileInvestmentSchema,
  profileLiabilitySchema,
  profileTangibleAssetSchema,
  transferSchema,
} from '$lib/schemas'
import { appStore } from '$lib/stores/app.svelte'

type App = typeof appStore

export type ToolResult = { content: { type: 'text'; text: string }[] }

/**
 * MCP tool annotations, a hint to clients (relay agents and WebMCP browser
 * agents alike) about what a tool does before they call it. A browser agent
 * acts on page content, so prompt-injection risk is higher here; a
 * `destructiveHint` at least lets a well-behaved agent ask first.
 */
export type ToolAnnotations = { readOnlyHint?: boolean; destructiveHint?: boolean }

const READ_ONLY: ToolAnnotations = { readOnlyHint: true }
const WRITE: ToolAnnotations = { readOnlyHint: false }
const DESTRUCTIVE: ToolAnnotations = { readOnlyHint: false, destructiveHint: true }

/**
 * A tool definition shared by both surfaces: the in-browser MCP server
 * (src/lib/mcp/mcp-server.ts, reached through the local relay) and WebMCP
 * (src/lib/mcp/web-mcp.ts, reached by agents running in the browser).
 * `execute` validates its input with `inputSchema` itself, so each surface
 * only has to forward raw arguments.
 */
export type KalkulTool = {
  name: string
  description: string
  inputSchema: z.ZodObject | undefined
  annotations: ToolAnnotations
  execute: (args: Record<string, unknown>) => ToolResult
}

function text(value: unknown): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] }
}

function findPortfolio(app: App, id: string) {
  const portfolio = app.portfolios.find((p) => p.id === id)
  if (!portfolio) throw new Error(`Unknown portfolio id: ${id}`)
  return portfolio
}

// The item schema for each plan list, to validate an upsert_plan_item payload
// against the list it is meant for (the input schema can only say "one of").
const LIST_ITEM_SCHEMAS = {
  investments: profileInvestmentSchema,
  tangible_assets: profileTangibleAssetSchema,
  liabilities: profileLiabilitySchema,
  incomes: incomeSchema,
  expenses: expenseSchema,
  transfers: transferSchema,
}

const planListInput = {
  portfolio_id: z.string(),
  list: z.enum(PLAN_LIST_KEYS),
}

function tool<S extends z.ZodObject>(
  name: string,
  description: string,
  inputSchema: S,
  annotations: ToolAnnotations,
  execute: (args: z.output<S>) => ToolResult,
): KalkulTool {
  return {
    name,
    description,
    inputSchema,
    annotations,
    execute: (args) => execute(inputSchema.parse(args)),
  }
}

export function kalkulTools(app: App = appStore): KalkulTool[] {
  return [
    {
      name: 'get_data',
      description:
        "The user's profile (financial data: what they have today) and portfolios (plans: scenarios, each holding its own copy of the financial data it was created from, edited since)",
      inputSchema: undefined,
      annotations: READ_ONLY,
      execute: () => text(JSON.parse(app.exportBackup())),
    },
    tool(
      'update_profile',
      "Merge the given fields into the profile, which is the user's financial data: what they have today. Array fields (investments, tangible_assets, liabilities, incomes, expenses, transfers, past_transfers, investment_openings, past_investments, past_transfers_complete_to, past_balances) replace the whole list, so fetch, edit and write back the full array. Never use this while working on a plan: a plan holds its own copy of the data, so use upsert_plan_item and remove_plan_item, which change that plan only. Financial data has no planned timing: every item is already running (start immediately or now, end never, pay-off at term, no exit or sale date, no one-time items); when something starts, ends, is bought or sold belongs to a plan's copy of the item, via upsert_plan_item. Incomes and expenses are recurring and carry frequency, start, end and change_over_time. A financed tangible asset carries outstanding_balance only; down_payment belongs to a plan's copy. In a snapshot, a missing cash_amount, an investment entry with no balance ({ id }) or a tangible asset entry with no value records an unknown figure, which History calculates; an investment or asset with no entry was not held, and no cash is cash_amount: 0. past_transfers is history, not planning: each entry is an amount that moved between cash ('cash') and an investment (its id), or between two investments, on a past date (YYYY-MM-DD). It replaces the whole list like the other arrays, explains the change between two snapshots and never changes a balance. investment_openings is history too: at most one entry per investment (id is the investment's id) stating what it held at the start of a date before its first snapshot, 0 for one opened that day, so its past_transfers from that date on are measured. past_investments lists investments the user no longer holds (id, name, closed_on, closing_balance when something was left): history only, in no balance or snapshot, each measured from its investment_openings entry to its closing with the past_transfers that name its id. past_transfers_complete_to states, per investment id, the date up to which past_transfers holds every transfer into and out of it; set it when loading a full history (a bank export, a broker statement) so recurring transfers are not counted on top of the payments entered. past_balances states what one investment (investment_id, held or past) was worth at the end of a past date, from a statement or from holdings and prices: history only, in no snapshot or net worth figure, at most one per investment and date, after its investment_openings entry and before a past investment's closed_on; each splits the investment's measurement into periods and never changes a balance.",
      profileFieldsSchema.partial(),
      WRITE,
      (args) => {
        app.updateProfile(args)
        return text(app.profile.toJSON())
      },
    ),
    tool(
      'add_portfolio',
      "Create a portfolio (plan): a scenario built on a copy of the profile's cash and items taken now, which the plan keeps as its base. Change the copy with upsert_plan_item and remove_plan_item. Returns its id",
      portfolioSchema.pick({
        name: true,
        notes: true,
        start_date: true,
        end_date: true,
        inflation_rate: true,
      }),
      WRITE,
      (args) => text({ id: app.addPortfolio(createPlan(app.profile, args)) }),
    ),
    tool(
      'update_portfolio',
      "Merge the given fields into the portfolio with this id: name, notes, dates, inflation_rate and cash_amount (the cash the plan opens with). For the plan's items prefer upsert_plan_item and remove_plan_item. The base is what the plan was created from and is never edited.",
      portfolioSchema.omit({ base: true }).partial().required({ id: true }),
      WRITE,
      ({ id, ...updates }) => {
        const portfolio = findPortfolio(app, id)
        portfolio.update(updates)
        return text(portfolio.toJSON())
      },
    ),
    tool(
      'delete_portfolio',
      'Delete the portfolio with this id',
      z.object({ id: z.string() }),
      DESTRUCTIVE,
      ({ id }) => {
        findPortfolio(app, id).delete()
        return text({ ok: true })
      },
    ),
    tool(
      'upsert_plan_item',
      'Add or change an item in a plan: replaced by id when the plan has it, else added. The change lands on the plan only. Use this, never update_profile, for whatever is changed while working on a plan. A financed tangible asset carries outstanding_balance (the loan, which the projection uses). One added in the plan also carries down_payment (the cash paid at purchase, shown in the plan dialog): keep outstanding_balance at value less down_payment and change the two together, or leave down_payment out and the dialog derives it from the balance. One the plan was created with has no down_payment: change its outstanding_balance alone. Returns the portfolio.',
      z.object({
        ...planListInput,
        // Not a union of the item schemas: z.union takes the first that parses
        // and z.object strips unknown keys, so a transfer would come out as an
        // income without its endpoints. The list's own schema validates below.
        item: z.looseObject({ id: z.string() }),
      }),
      WRITE,
      ({ portfolio_id, list, item }) => {
        const portfolio = findPortfolio(app, portfolio_id)
        const parsed = LIST_ITEM_SCHEMAS[list].parse(item)
        upsertPlanItem(list, parsed, portfolio)
        return text(portfolio.toJSON())
      },
    ),
    tool(
      'remove_plan_item',
      'Remove an item from a plan. Financial data is never changed. Returns the portfolio.',
      z.object({ ...planListInput, id: z.string() }),
      DESTRUCTIVE,
      ({ portfolio_id, list, id }) => {
        const portfolio = findPortfolio(app, portfolio_id)
        removePlanItem(list, id, portfolio)
        return text(portfolio.toJSON())
      },
    ),
    tool(
      'get_projection',
      "Yearly projection of a portfolio computed by the app, simulated month by month (balances at the end of each December, flows summed over the year): `years` holds net worth, cash, investments, tangible assets and liabilities with a per-item breakdown, each investment's cost basis (`costBasisByItem`: what was paid in and is still in it, which a transfer's tax is counted from), the year's cash flow (income, expenses, property tax, installments and transfers per item), portfolio value, FI % and runway. The projection stops at the first thing the plan cannot pay for: `error` then names the month, the balance that ran short (`sourceId`, 'cash' or an investment) and the item it could not cover, and `years` ends with the year before it",
      z.object({ portfolio_id: z.string() }),
      READ_ONLY,
      ({ portfolio_id }) =>
        text(projectPlan(findPortfolio(app, portfolio_id).toJSON(), app.profile.toJSON())),
    ),
  ]
}
