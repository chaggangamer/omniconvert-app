// A small hand-written JSON Schema draft-07 SUBSET validator. ajv compiled
// validators with `new Function`, which the site CSP (script-src 'self')
// blocks, so json-schema could not run in the built page. This subset runs
// as plain code instead.
//
// Supported keywords: type, required, properties, enum, minimum, maximum,
// minLength, maxLength, pattern, items (schema or tuple), additionalProperties
// (false or schema), and boolean schemas. Annotation-only keywords (title,
// description, default, examples, $schema, $id) are ignored. Anything else is
// an unsupportedSchemaError naming the keyword, so the tool never silently
// accepts a schema it cannot actually enforce.

export class unsupportedSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedSchemaError";
  }
}

const TYPES = ["object", "array", "string", "number", "integer", "boolean", "null"];

/** Keywords that describe the schema without constraining the value. */
const ANNOTATIONS = new Set(["title", "description", "default", "examples", "$schema", "$id"]);

const typeOf = (value: unknown): string => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value === "number" ? "number" : typeof value;
};

const matchesType = (value: unknown, type: string): boolean => {
  if (type === "integer") return typeof value === "number" && Number.isInteger(value);
  return typeOf(value) === type;
};

const typeLabel = (types: string[]): string => {
  const parts = types.map((type) => (/^[aeiou]/.test(type) ? `an ${type}` : `a ${type}`));
  return parts.length <= 1 ? parts[0] : `one of ${types.join(", ")}`;
};

/** Human name for an enum member, quoted when it is a string. */
const enumLabel = (value: unknown): string => (typeof value === "string" ? JSON.stringify(value) : String(value));

const deepEqual = (left: unknown, right: unknown): boolean => {
  if (left === right) return true;
  if (typeof left !== typeof right || left === null || right === null) return false;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => deepEqual(item, right[index]));
  }
  if (typeof left === "object" && typeof right === "object") {
    const a = left as Record<string, unknown>;
    const b = right as Record<string, unknown>;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => key in b && deepEqual(a[key], b[key]));
  }
  return false;
};

/** JSON-pointer style path prefix, "" at the root, "/items/0" inside. */
const join = (path: string, key: string | number): string =>
  path === "" ? `/${String(key)}` : `${path}/${String(key)}`;

const isSchema = (value: unknown): boolean =>
  typeof value === "object" && value !== null && !Array.isArray(value) || typeof value === "boolean";

/** Validate `value` against the schema subset; returns one error line each. */
export function validateSchemaSubset(schema: unknown, value: unknown, path = ""): string[] {
  if (schema === true) return [];
  if (schema === false) return [`${path || "/"} is not allowed here`];
  if (!isSchema(schema) || Array.isArray(schema)) {
    throw new unsupportedSchemaError("The schema must be an object or a boolean.");
  }
  const node = schema as Record<string, unknown>;
  for (const key of Object.keys(node)) {
    if (ANNOTATIONS.has(key)) continue;
    if (!SUPPORTED.has(key)) {
      throw new unsupportedSchemaError(`"${key}" is not supported by this validator; supported keywords: ${[...SUPPORTED].join(", ")}.`);
    }
  }
  const errors: string[] = [];

  if ("type" in node) {
    const raw = node.type;
    const types = (Array.isArray(raw) ? raw : [raw]).map(String);
    const bad = types.find((type) => !TYPES.includes(type));
    if (types.length === 0 || bad !== undefined) {
      throw new unsupportedSchemaError(`"type" must be one of ${TYPES.join(", ")}${bad ? `; got "${bad}"` : ""}.`);
    }
    if (!types.some((type) => matchesType(value, type))) {
      errors.push(`${path || "/"} must be ${typeLabel(types)}`);
    }
  }

  if ("enum" in node) {
    const options = node.enum;
    if (!Array.isArray(options)) throw new unsupportedSchemaError('"enum" must be an array.');
    if (!options.some((option) => deepEqual(option, value))) {
      errors.push(`${path || "/"} must be one of: ${options.map(enumLabel).join(", ")}`);
    }
  }

  if ("minimum" in node || "maximum" in node) {
    if (typeof value === "number") {
      if ("minimum" in node && (typeof node.minimum !== "number" || value < node.minimum)) {
        errors.push(`${path || "/"} must be at least ${node.minimum}`);
      }
      if ("maximum" in node && (typeof node.maximum !== "number" || value > node.maximum)) {
        errors.push(`${path || "/"} must be at most ${node.maximum}`);
      }
    }
  }

  if ("minLength" in node || "maxLength" in node) {
    if (typeof value === "string") {
      if ("minLength" in node && (typeof node.minLength !== "number" || value.length < node.minLength)) {
        errors.push(`${path || "/"} must be at least ${node.minLength} characters`);
      }
      if ("maxLength" in node && (typeof node.maxLength !== "number" || value.length > node.maxLength)) {
        errors.push(`${path || "/"} must be at most ${node.maxLength} characters`);
      }
    }
  }

  if ("pattern" in node) {
    if (typeof value === "string") {
      if (typeof node.pattern !== "string") throw new unsupportedSchemaError('"pattern" must be a string.');
      let re: RegExp;
      try {
        re = new RegExp(node.pattern);
      } catch {
        throw new unsupportedSchemaError(`"pattern" is not a valid regular expression: ${node.pattern}`);
      }
      if (!re.test(value)) errors.push(`${path || "/"} must match ${node.pattern}`);
    }
  }

  if ("required" in node && typeOf(value) === "object") {
    const names = node.required;
    if (!Array.isArray(names) || names.some((name) => typeof name !== "string")) {
      throw new unsupportedSchemaError('"required" must be an array of property names.');
    }
    for (const name of names as string[]) {
      if (!(name in (value as Record<string, unknown>))) {
        errors.push(`${path || "/"} missing required property "${name}"`);
      }
    }
  }

  if ("properties" in node && typeOf(value) === "object") {
    if (!isSchema(node.properties) || Array.isArray(node.properties)) {
      throw new unsupportedSchemaError('"properties" must be an object of schemas.');
    }
    const properties = node.properties as Record<string, unknown>;
    for (const [name, property] of Object.entries(properties)) {
      if (name in (value as Record<string, unknown>)) {
        errors.push(...validateSchemaSubset(property, (value as Record<string, unknown>)[name], join(path, name)));
      }
    }
  }

  if ("items" in node && typeOf(value) === "array") {
    const items = node.items;
    if (Array.isArray(items)) {
      (value as unknown[]).forEach((item, index) => {
        if (index < items.length) errors.push(...validateSchemaSubset(items[index], item, join(path, index)));
      });
    } else if (isSchema(items)) {
      (value as unknown[]).forEach((item, index) => {
        errors.push(...validateSchemaSubset(items, item, join(path, index)));
      });
    } else {
      throw new unsupportedSchemaError('"items" must be a schema or an array of schemas.');
    }
  }

  if ("additionalProperties" in node && typeOf(value) === "object") {
    const extra = node.additionalProperties;
    const known = isSchema(node.properties) && !Array.isArray(node.properties)
      ? new Set(Object.keys(node.properties as object))
      : new Set<string>();
    if (extra === false) {
      for (const name of Object.keys(value as object)) {
        if (!known.has(name)) errors.push(`${path || "/"} unexpected property "${name}"`);
      }
    } else if (isSchema(extra)) {
      for (const [name, item] of Object.entries(value as object)) {
        if (!known.has(name)) errors.push(...validateSchemaSubset(extra, item, join(path, name)));
      }
    }
  }

  return errors;
}

const SUPPORTED = new Set([
  "type", "required", "properties", "enum", "minimum", "maximum",
  "minLength", "maxLength", "pattern", "items", "additionalProperties",
]);
