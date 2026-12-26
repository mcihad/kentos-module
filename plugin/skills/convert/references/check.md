# The check by hand

For [step 6](../SKILL.md#6-check-the-file), if neither KentOS nor its checker is on this computer. The panel checks every file again before an installation, so a mistake that stays costs time, but does no harm. Write in the report that no program checked the file.

First compare each field with [the schema](files/schema.md): its name, its form, and its limits. An unknown field makes the whole file invalid. Then go through what a schema cannot say:

| Part | What must be true |
| --- | --- |
| Whole file | At most 200 KB, valid JSON, and no name twice in the same object |
| `image`, `build` | Exactly one of them. The folder and the `Dockerfile` of `build` exist. |
| `breakingVersions` | None is newer than `version` |
| `icon` | The file lies beside the manifest, has at most 64 KB, and [only draws](manifest.md#icons) |
| `health` | Each process with a port has it, with exactly one of `http`, `tcp`, and `command`. The port in it exists, and for `http` it has the protocol `http`. |
| `ports` | No number stands twice in one process |
| `copies` | `default` is at most `max`. A process with a volume has at most one copy. |
| `sharedMemoryMb` | It is at most `memoryMb` |
| Paths | No path of a volume, of `temporary`, or of `files` is the same as another one or lies inside it |
| `volumes`, `tasks`, `addresses`, `provides` | Each named process and port exists. An address leads to a port with the protocol `http`, and no two addresses have the same `defaultSubdomain`. |
| Names | No name stands twice under `processes`, `requires`, and `access` together, and none is `localhost` |
| `requires` | `minVersion` stands with `http` only together with `module`, and never with `s3`, `smtp`, or `tcp` |
| `provides` | A database or Redis names its `version` and its `admin`, and S3 its `admin`. `smtp` cannot be offered. |
| `env` | Each variable has exactly one of `value`, `generate`, and `ask`. No two of them contain each other. |
| `generate` | `length` stands only with `password`, and `bytes` only with `hex` and `base64`. Each of the three needs its number. |
| `ask` | `choices` stands only with `choice` and has at least two entries. `default` and `example` fit the type and the `pattern`. A `secret` has no `default`. |
| `immutable`, `secret` | `immutable` stands only with a value that is generated or asked for, and `secret` never with a `value` that everybody can read in the file |
| Placeholders | Each one leads to a name that exists, and to an output that its kind has, see [services](services.md) |
| `privileges` | Only the names in [this table](manifest.md#privileges). A right of root stands together with `root-user`. |

At the end, name the risks that an administrator must accept, for the report: each entry of `privileges`, `internet`, each entry of `access`, and each [extension of PostgreSQL](services.md#extensions) that is not free. Without any of them, the module gets the mark "Sıkı yalıtım".
