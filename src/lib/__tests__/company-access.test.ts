import { describe, it, expect, vi } from "vitest";
import { userHasCompanyAccess } from "../supabase/company-access";

function fakeClient(result: { data: unknown; error: unknown }) {
  return { rpc: vi.fn().mockResolvedValue(result) } as any;
}

describe("userHasCompanyAccess", () => {
  it("libera quando o banco diz que tem acesso", async () => {
    const client = fakeClient({ data: true, error: null });
    await expect(userHasCompanyAccess(client, "u1", "c1")).resolves.toBe(true);
    expect(client.rpc).toHaveBeenCalledWith("has_company_access", {
      p_user_id: "u1",
      p_company_id: "c1",
    });
  });

  it("bloqueia quando o banco diz que não tem acesso (ex.: profissional)", async () => {
    await expect(userHasCompanyAccess(fakeClient({ data: false, error: null }), "u1", "c1")).resolves.toBe(false);
  });

  it("bloqueia em caso de erro no banco", async () => {
    const client = fakeClient({ data: null, error: { message: "falhou" } });
    await expect(userHasCompanyAccess(client, "u1", "c1")).resolves.toBe(false);
  });

  it("bloqueia sem empresa, sem consultar o banco", async () => {
    for (const bad of [undefined, null, "", "   ", 123, {}]) {
      const client = fakeClient({ data: true, error: null });
      await expect(userHasCompanyAccess(client, "u1", bad)).resolves.toBe(false);
      expect(client.rpc).not.toHaveBeenCalled();
    }
  });
});
