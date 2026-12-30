import { Prisma } from '@prisma/client';
import { AppError } from '@/utils/app-error';

type Row = Record<string, unknown>;

/** The one model that is not owned by an organization: it is the organization. */
const UNSCOPED_MODELS = new Set(['Organization']);
const FILTERED = new Set(['findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'findMany', 'count', 'aggregate', 'groupBy', 'update', 'updateMany', 'delete', 'deleteMany']);
const CREATES = new Set(['create', 'createMany', 'createManyAndReturn']);

const relationFields = new Map(
  Prisma.dmmf.datamodel.models.map((model) => [model.name, new Set(model.fields.filter((f) => f.kind === 'object').map((f) => f.name))]),
);

const assertSameOrganization = (row: Row | undefined, organizationId: string): void => {
  if (row && 'organizationId' in row && row.organizationId !== undefined && row.organizationId !== organizationId) {
    throw new AppError('TENANT_MISMATCH', 403, 'That belongs to another organization.');
  }
};

/** A write through a relation reaches rows this function never sees, so it is refused outright. */
const assertNoRelationWrite = (model: string, data: Row): void => {
  const relation = Object.keys(data).find((key) => data[key] !== undefined && relationFields.get(model)?.has(key));
  if (relation) throw new AppError('TENANT_NESTED_WRITE', 500, `Write ${model}.${relation} by its own id, not through the relation.`);
};

const checkData = (model: string, data: Row, organizationId: string): void => {
  assertSameOrganization(data, organizationId);
  assertNoRelationWrite(model, data);
};

const stamp = (model: string, data: Row, organizationId: string): Row => {
  checkData(model, data, organizationId);
  return { ...data, organizationId };
};

const filter = (where: Row | undefined, organizationId: string): Row => {
  assertSameOrganization(where, organizationId);
  return { ...where, organizationId };
};

/** The arguments of one Prisma operation, limited to one organization. Never changes what it is given. */
export const scopeArgs = (model: string, operation: string, args: unknown, organizationId: string): unknown => {
  if (UNSCOPED_MODELS.has(model)) return args;
  const input = (args ?? {}) as { where?: Row; data?: Row | Row[]; create?: Row; update?: Row };
  if (CREATES.has(operation)) {
    const data = input.data as Row | Row[];
    return { ...input, data: Array.isArray(data) ? data.map((row) => stamp(model, row, organizationId)) : stamp(model, data, organizationId) };
  }
  if (operation === 'upsert') {
    checkData(model, input.update as Row, organizationId);
    return { ...input, where: filter(input.where, organizationId), create: stamp(model, input.create as Row, organizationId) };
  }
  if (FILTERED.has(operation)) {
    if (input.data && !Array.isArray(input.data)) checkData(model, input.data, organizationId);
    return { ...input, where: filter(input.where, organizationId) };
  }
  throw new AppError('TENANT_UNSUPPORTED_OPERATION', 500, `${model}.${operation} cannot be limited to one organization.`);
};
