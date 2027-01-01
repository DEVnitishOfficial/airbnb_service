import { describe, expect, it } from "vitest";
import { renderMailTemplate } from "./template.handler";

const booking = {
  bookingId: 11,
  hotelId: 4,
  checkIn: "2027-01-10",
  checkOut: "2027-01-12",
  amount: "5500.50",
  expiresAt: "2027-01-01T10:10:00.000Z",
};

describe("renderMailTemplate", () => {
  it.each(["booking-pending", "booking-confirmed", "booking-expired"])(
    "renders %s with the booking's details",
    async (id) => {
      const html = await renderMailTemplate(id, booking);
      expect(html).toContain("#11");
      expect(html).toContain("2027-01-10");
    },
  );

  it("escapes values, so a parameter cannot inject markup", async () => {
    const html = await renderMailTemplate("welcome", {
      name: "<script>x</script>",
      appName: "Stays",
      supportEmail: "help@stays.dev",
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it.each(["../../.env", "nope", "welcome.hbs"])("refuses the template id %s", async (id) => {
    await expect(renderMailTemplate(id, {})).rejects.toThrow(/Unknown email template/);
  });

  it("fails on a missing parameter instead of mailing a blank", async () => {
    await expect(renderMailTemplate("booking-confirmed", { bookingId: 11 })).rejects.toThrow();
  });
});
