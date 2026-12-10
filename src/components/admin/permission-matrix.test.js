import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PermissionMatrix } from "@/components/admin/permission-matrix";

describe("PermissionMatrix", () => {
  it("renders standalone update permissions as toggleable actions", () => {
    const markup = renderToStaticMarkup(
      createElement(PermissionMatrix, {
        applications: [
          {
            id: "centrix_as_mobile",
            label: "Centrix AS Mobile",
            modules: [
              {
                module: "centrix_as_mobile",
                label: "Centrix AS Mobile",
                features: [
                  {
                    key: "sales_price",
                    label: "Quantity popup selling price",
                    permissions: [
                      {
                        id: 17,
                        action: "update",
                        permission_name:
                          "Centrix AS Mobile / Quantity popup selling price — Update",
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
        groups: [],
        assignedIds: new Set([17]),
        onToggle: () => {},
        onToggleMany: () => {},
      }),
    );

    expect(markup).toContain(">Update</th>");
    expect(markup).toContain(
      'title="Centrix AS Mobile / Quantity popup selling price — Update"',
    );
    expect(markup).toContain('type="checkbox"');
  });
});
