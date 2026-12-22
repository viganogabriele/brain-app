import { PALETTE, maskCode } from "@brain/shared";
import type { FieldDef, FieldValue, PaletteColor, View } from "@brain/shared";

import type {
  CollectionModel,
  ScanResult,
  VaultFile,
  VaultModel,
  VaultRules,
} from "../vault/types.ts";
import type { BrainSchema, CollectionDeclaration } from "./brain-schema.ts";
import { rulesOf } from "./brain-schema.ts";
import { inferFieldType, isNonEmpty } from "./infer.ts";

function directory(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

function hasFields(file: VaultFile): boolean {
  return file.frontmatter.ok && Object.keys(file.frontmatter.fields).length > 0;
}

function fieldValues(items: VaultFile[], name: string): FieldValue[] {
  return items.flatMap((file) => {
    const value = file.frontmatter.fields[name];

    return isNonEmpty(value) ? [value] : [];
  });
}

function fieldsOf(
  items: VaultFile[],
  template: VaultFile | undefined,
  declaration: CollectionDeclaration,
): FieldDef[] {
  const names = new Set(Object.keys(declaration.fields ?? {}));

  for (const file of [...(template ? [template] : []), ...items]) {
    for (const key of Object.keys(file.frontmatter.fields)) {
      names.add(key);
    }
  }

  return [...names].map((name) => {
    const declared = declaration.fields?.[name];
    const values = fieldValues(items, name);
    const fallback = template?.frontmatter.fields[name];
    let type = inferFieldType(values);

    if (values.length === 0 && fallback !== undefined) {
      const templateType = Array.isArray(fallback) ? "list" : inferFieldType([fallback]);

      if (["boolean", "number", "list"].includes(templateType)) {
        type = templateType;
      }
    }

    type = declared?.type ?? (name === "email" ? "text" : type);

    return {
      name,
      type,
      alias: declared?.alias || name === "aliases" || undefined,
      values: type === "enum" ? (declared?.values ?? []) : null,
      required: declared?.required ?? false,
      staleAfterDays: declared?.stale_after_days ?? null,
      agenda: type === "date" && (declared?.agenda ?? true),
      declared: declared !== undefined,
    };
  });
}

function viewsOf(
  declaration: CollectionDeclaration,
  fields: FieldDef[],
  items: VaultFile[],
): View[] {
  const views: View[] = [];

  for (const view of declaration.views ?? []) {
    const options = {
      label: view.label,
      filter: view.filter,
    };

    if (view.type === "table") {
      if (
        view.sort === undefined ||
        fields.some((field) => field.name === view.sort?.replace(/^-/, ""))
      ) {
        views.push({ ...options, type: "table", sort: view.sort ?? null });
      }
    } else if (view.type === "board") {
      const field = fields.find((candidate) => candidate.name === view.group_by);

      if (
        field &&
        (field.type === "enum" ||
          new Set(fieldValues(items, field.name).map((value) => JSON.stringify(value))).size <= 8)
      ) {
        views.push({ ...options, type: "board", groupBy: field.name });
      }
    } else {
      const name =
        view.field ?? fields.find((field) => field.type === "date" && field.agenda)?.name;

      if (name && fields.some((field) => field.name === name && field.type === "date")) {
        views.push({ ...options, type: "calendar", field: name });
      }
    }
  }

  return views.length > 0 ? views : [{ type: "table", sort: null }];
}

function paletteColor(color: string | undefined): PaletteColor | undefined {
  return PALETTE.find((candidate) => candidate === color);
}

function isRaw(value: FieldValue): value is { raw: string } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function titleValue(value: FieldValue | undefined): value is string | number | boolean {
  return typeof value === "string"
    ? value !== ""
    : typeof value === "number" || typeof value === "boolean";
}

/** `spring-meetup-2026-10` as words: "Spring meetup 2026-10". Dates keep their dashes. */
function readableSlug(slug: string): string {
  const words = slug.replace(/(?<!\d)[-_]+|[-_]+(?!\d)/g, " ").trim();

  return words ? words.charAt(0).toUpperCase() + words.slice(1) : slug;
}

export function buildVaultModel(
  scan: ScanResult,
  schema: BrainSchema | null,
  schemaError: string | null,
  rules: VaultRules = rulesOf(schema),
): VaultModel {
  const items = scan.items.toSorted((left, right) => left.path.localeCompare(right.path));

  const definitions = new Map<
    string,
    { folder: string; declaration: CollectionDeclaration; declared: boolean }
  >();

  const declaredFolders = new Set<string>();

  for (const [name, declaration] of Object.entries(schema?.collections ?? {})) {
    const folder = declaration.folder ?? name;

    definitions.set(name, { folder, declaration, declared: true });
    declaredFolders.add(folder);
  }

  const folders = new Set([...items, ...scan.templates].map((file) => directory(file.path)));

  for (const folder of [...folders].toSorted()) {
    if (folder === "" || declaredFolders.has(folder)) {
      continue;
    }

    const direct = items.filter((file) => directory(file.path) === folder);

    const templateHasFields = scan.templates.some(
      (file) => directory(file.path) === folder && hasFields(file),
    );

    if (!templateHasFields && direct.filter(hasFields).length <= direct.length / 2) {
      continue;
    }

    const shortName = folder.slice(folder.lastIndexOf("/") + 1);
    let name = definitions.has(shortName) ? folder.replaceAll("/", "-") : shortName;

    while (definitions.has(name)) {
      name += "-";
    }

    definitions.set(name, { folder, declaration: {}, declared: false });
  }

  const names = [
    ...new Set([
      ...(schema?.order ?? []).filter((name) => definitions.has(name)),
      ...[...definitions.keys()].toSorted(),
    ]),
  ];

  const reserved = new Set(
    [...definitions.values()].flatMap(({ declaration }) => {
      const color = paletteColor(declaration.color);

      return color ? [color] : [];
    }),
  );

  const assigned = new Set<PaletteColor>(reserved);
  const collections: CollectionModel[] = [];

  for (const name of names) {
    const definition = definitions.get(name);

    if (!definition) {
      continue;
    }

    const { folder, declaration, declared } = definition;
    const members = items.filter((file) => directory(file.path) === folder);

    const template = ["_template.md", "template.md"].flatMap((filename) =>
      scan.templates.filter((file) => file.path === `${folder}/${filename}`),
    )[0];

    const fields = fieldsOf(members, template, declaration);

    const titleField =
      declaration.title ??
      ["title", "name"].find(
        (key) => fieldValues(members, key).length > 0 || declaration.fields?.[key] !== undefined,
      ) ??
      null;

    const doneField = fields.some((field) => field.name === declaration.done)
      ? (declaration.done ?? null)
      : null;

    let color = paletteColor(declaration.color);

    if (!color) {
      color = PALETTE.find((candidate) => !assigned.has(candidate));

      if (!color) {
        assigned.clear();
        color = PALETTE[0];
      }

      assigned.add(color);
    }

    const summary =
      declaration.summary?.slice(0, 3) ??
      fields
        .flatMap((field) => {
          const values = fieldValues(members, field.name);

          return field.name !== titleField &&
            field.name !== doneField &&
            field.type !== "boolean" &&
            values.some((value) => value !== null && !isRaw(value))
            ? [field.name]
            : [];
        })
        .slice(0, 2);

    const label = name.replace(/[-_]/g, " ");

    collections.push({
      name,
      folder,
      declared,
      label: declaration.label ?? label.charAt(0).toUpperCase() + label.slice(1),
      icon: declaration.icon ?? "folder",
      color,
      titleField,
      summary,
      fields,
      views: viewsOf(declaration, fields, members),
      doneField,
      issues: declaration.issues,
      template: template?.path ?? null,
      templateFields:
        template && fields.some((field) => field.alias || field.name === "email")
          ? Object.fromEntries(
              Object.entries(template.frontmatter.fields).filter(([key]) =>
                fields.some(
                  (field) =>
                    field.name === key &&
                    (field.alias ||
                      field.name === "email" ||
                      field.type === "enum" ||
                      (field.type === "boolean" && field.name !== "private")),
                ),
              ),
            )
          : undefined,
    });
  }

  const byFolder = new Map(collections.map((collection) => [collection.folder, collection]));

  return {
    collections,
    collectionOf: (path) => byFolder.get(directory(path))?.name ?? null,
    titleOf: (file) => {
      const field = byFolder.get(directory(file.path))?.titleField;

      for (const name of [...(field ? [field] : []), "title", "name"]) {
        const value = file.frontmatter.fields[name];

        if (titleValue(value)) {
          return String(value);
        }
      }

      return /^# +(\S.*)$/m.exec(maskCode(file.body))?.[1]?.trimEnd() ?? readableSlug(file.slug);
    },
    rules,
    check: schema?.check ?? null,
    schemaError,
  };
}
