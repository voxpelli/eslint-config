// Flag groups shared by the commands. peowly lists them in --help under their listGroup.

export const projectFlags = /** @satisfies {import('peowly').AnyFlags} */ ({
  'allow-read': {
    description: 'Trust an installed binding directory outside the root (repeatable)',
    listGroup: 'Project',
    multiple: true,
    type: 'string',
  },
  root: {
    description: 'Project root (default: the current directory)',
    listGroup: 'Project',
    type: 'string',
  },
});

export const familyFlags = /** @satisfies {import('peowly').AnyFlags} */ ({
  family: {
    description: 'Limit to a native family, such as eslint-flat (repeatable)',
    listGroup: 'Project',
    multiple: true,
    type: 'string',
  },
});

export const outputFlags = /** @satisfies {import('peowly').AnyFlags} */ ({
  json: {
    'default': false,
    description: 'Machine-readable output on stdout',
    listGroup: 'Output',
    type: 'boolean',
  },
});

export const ownershipFlags = /** @satisfies {import('peowly').AnyFlags} */ ({
  adopt: {
    'default': false,
    description: 'Take ownership of byte-identical existing outputs',
    listGroup: 'Ownership',
    type: 'boolean',
  },
  prune: {
    'default': false,
    description: 'Delete unchanged owned outputs that are no longer required',
    listGroup: 'Ownership',
    type: 'boolean',
  },
});
