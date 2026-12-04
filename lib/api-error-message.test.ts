import { describe, expect, it } from "vitest";

import { getApiErrorDetail, getApiErrorMessage } from "./api-error-message";

describe("getApiErrorMessage", () => {
  it("shows the staff discount limit instruction", () => {
    expect(
      getApiErrorMessage(
        {
          response: {
            data: {
              detail: {
                code: "STAFF_DISCOUNT_LIMIT_EXCEEDED",
                message:
                  "This discount is above your Rs 50.00 authorization limit. Ask your manager to apply it to this order.",
                limit: 50,
              },
            },
          },
        },
        "Failed to apply discount",
      ),
    ).toBe(
      "This discount is above your Rs 50.00 authorization limit. Ask your manager to apply it to this order.",
    );
  });

  it("formats channel-specific consent errors", () => {
    expect(
      getApiErrorMessage(
        {
          response: {
            data: {
              detail: {
                code: "CONSENT_CAPTURE_FAILED",
                errors: {
                  sms: "Phone marketing requires a valid customer phone number",
                  email: "Email marketing requires a customer email address",
                },
              },
            },
          },
        },
        "fallback",
      ),
    ).toBe(
      "SMS: Phone marketing requires a valid customer phone number; EMAIL: Email marketing requires a customer email address",
    );
  });

  it("includes drawer blockers returned during day-close confirmation", () => {
    expect(
      getApiErrorMessage(
        {
          response: {
            data: {
              detail: {
                message: "Day close is blocked by incomplete drawer controls.",
                blockers: ["General drawer must be recounted."],
              },
            },
          },
        },
        "Request failed",
      ),
    ).toBe("Day close is blocked by incomplete drawer controls.\n• General drawer must be recounted.");
  });
});

describe("getApiErrorDetail", () => {
  it("reads the backend error envelope instead of FastAPI's detail", () => {
    const detail = getApiErrorDetail({
      response: {
        status: 409,
        data: {
          status: "error",
          message: "This table already has a reservation that overlaps this time window.",
          errors: [
            {
              code: "RESERVATION_CONFLICT",
              message:
                "This table already has a reservation that overlaps this time window.",
              conflicts: [
                {
                  order_id: 62173,
                  table_id: 889,
                  customer_name: "Test1",
                  scheduled_at: "2026-12-05T07:15:00+00:00",
                  end_at: "2026-12-05T08:15:00+00:00",
                  status: "scheduled",
                },
              ],
            },
          ],
        },
      },
    });

    expect(detail.status).toBe(409);
    expect(detail.code).toBe("RESERVATION_CONFLICT");
    expect(detail.message).toBe(
      "This table already has a reservation that overlaps this time window.",
    );
    expect(detail.conflicts).toHaveLength(1);
    expect(detail.conflicts[0].customer_name).toBe("Test1");
    expect(detail.blocks).toEqual([]);
  });

  it("keeps hard-block codes separate from conflicts", () => {
    const detail = getApiErrorDetail({
      response: {
        status: 409,
        data: {
          status: "error",
          message: "Table is currently occupied by an unpaid guest bill.",
          errors: [
            {
              code: "TABLE_HARD_BLOCKED",
              message: "Table is currently occupied by an unpaid guest bill.",
              blocks: [{ table_id: 12, reason: "unpaid_order" }],
            },
          ],
        },
      },
    });

    expect(detail.code).toBe("TABLE_HARD_BLOCKED");
    expect(detail.conflicts).toEqual([]);
    expect(detail.blocks).toHaveLength(1);
  });

  it("still understands FastAPI's detail wrapper", () => {
    const detail = getApiErrorDetail({
      response: {
        status: 409,
        data: {
          detail: {
            code: "RESERVATION_CONFLICT",
            message: "Overlap",
            conflicts: [{ order_id: 1 }],
          },
        },
      },
    });

    expect(detail.code).toBe("RESERVATION_CONFLICT");
    expect(detail.message).toBe("Overlap");
    expect(detail.conflicts).toHaveLength(1);
  });

  it("falls back to the top-level message for plain string errors", () => {
    const detail = getApiErrorDetail({
      response: {
        status: 400,
        data: {
          status: "error",
          message: "At least one table must be selected for reservation",
          errors: [],
        },
      },
    });

    expect(detail.status).toBe(400);
    expect(detail.code).toBeUndefined();
    expect(detail.message).toBe(
      "At least one table must be selected for reservation",
    );
    expect(detail.conflicts).toEqual([]);
  });
});
