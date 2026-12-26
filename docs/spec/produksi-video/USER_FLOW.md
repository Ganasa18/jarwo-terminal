# Produksi Video — user flows

## Alur 1 · Minta video

| Step | Owner | Jarwo |
|---|---|---|
| 1 | Writes the request in chat and attaches files | Copies, checks, hashes and labels them |
| 2 | Corrects a role if needed | Writes brief, storyboard and cost |
| 3 | Approves the storyboard, or lets it run in dark factory mode | Starts production |

```mermaid
flowchart TD
  A[Request and files in chat] --> B[Check and label files]
  B --> C{Role unclear or rights missing?}
  C -- yes --> D[Ask the owner once]
  C -- no --> E[Storyboard and cost]
  D --> E
  E --> F{Dark factory?}
  F -- yes --> H[Produce]
  F -- no --> G[Owner approves or revises]
  G --> H
```

## Alur 2 · Produksi dan pemeriksaan

| Step | Owner | Jarwo |
|---|---|---|
| 1 | Watches on PC or phone, or does nothing | Builds scenes in parallel |
| 2 | | Renders a preview, an independent reviewer inspects it |
| 3 | | Repairs only the failing scene, then checks again |
| 4 | Decides when a limit is reached | Renders the final and verifies it |

```mermaid
flowchart TD
  A[Build scenes] --> B[Preview render]
  B --> C[Independent checks]
  C --> D{Hard failure or issue?}
  D -- no --> H[Final render and verify]
  D -- yes --> E{Under repair and cost limits?}
  E -- yes --> F[Repair the affected scene]
  F --> B
  E -- no --> G[Owner decides]
  G --> F
  H --> I[Ready]
```

## Alur 3 · Revisi

| Step | Owner | Jarwo |
|---|---|---|
| 1 | Picks a scene or a moment and says what to change | Shows what changes and what stays |
| 2 | | Changes that scope, compares the rest frame by frame |
| 3 | Compares before and after, keeps or goes back | Stores a new version |

```mermaid
flowchart TD
  A[Pick a scene or moment] --> B[Say the change]
  B --> C[Scope: changes and stays]
  C --> D[Render the affected scene]
  D --> E{Other scenes identical?}
  E -- yes --> F[New version]
  E -- no --> C
  F --> G[Keep or go back]
```

## Alur 4 · Ekspor

| Step | Owner | Jarwo |
|---|---|---|
| 1 | Picks sizes | Lays out and checks each size |
| 2 | Opens, downloads to the phone or takes the project | Writes files and the delivery manifest |

```mermaid
flowchart TD
  A[Pick sizes] --> B[Lay out each size]
  B --> C[Check each size]
  C --> D{Passed?}
  D -- yes --> E[Files ready]
  D -- no --> F[Repair that size]
  F --> C
```

## Alur 5 · Edit sendiri

| Step | Owner | Jarwo |
|---|---|---|
| 1 | Opens the editor, picks a layer, steps to a frame | Shows the exact frame |
| 2 | Moves, trims, splits, sets a keyframe, or asks the agent to change that layer | Writes the change to the composition, undoable |
| 3 | Saves | Checks the scenes that changed, stores a new version |

```mermaid
flowchart TD
  A[Open the editor] --> B[Pick a layer and a frame]
  B --> C{By hand or by the agent?}
  C -- by hand --> D[Change the layer]
  C -- agent --> E[Agent changes that layer]
  D --> F[Preview that frame]
  E --> F
  F --> G{Good?}
  G -- no --> H[Undo or change again]
  H --> B
  G -- yes --> I[Save, check, new version]
```

## Alur 6 · Layanan berbayar

| Step | Owner | Jarwo |
|---|---|---|
| 1 | | Finds that a scene cannot be made as asked with what is there |
| 2 | Goes on without it, pays, or sends a file | Asks once, with need, price and what is sent; other scenes go on |
| 3 | | Uses exactly the answer, for that step only |

```mermaid
flowchart TD
  A[Scene needs something missing] --> B{Possible locally?}
  B -- yes --> C[Make it locally]
  B -- no --> D[Ask the owner]
  D -- without --> E[Use the plain version]
  D -- pay --> F[Use the service once]
  D -- own file --> G[Label the file and go on]
```
