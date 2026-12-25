# Spec Kit guide

What Spec Kit is, how to install it, how to set it up in a project, and how to use it. Written for version **1.5.1** on macOS with Claude Code.

## What it is

[Spec Kit](https://github.com/github/spec-kit) is an open source toolkit from GitHub for **spec-driven development**: you agree on what to build in writing before the AI agent writes code. Each step produces a Markdown file that you review and the next step reads.

It has two parts:

| Part                | Where you use it | What it does                                       |
| ------------------- | ---------------- | -------------------------------------------------- |
| `specify` CLI       | Terminal         | Installs and updates Spec Kit's files in a project |
| `/speckit-*` skills | Claude Code chat | Do the work: write the spec, plan, tasks and code  |

### When to use it

- **Good fit:** features with several parts, unclear requirements, or decisions you want reviewed before any code exists.
- **Poor fit:** typos, one-line fixes and small refactors. The extra documents cost more than they save.
- **Bugs and early ideas:** these have their own shorter flows. See [Other flows](#other-flows).

## Install

You need Python 3.11+, [uv](https://docs.astral.sh/uv/) and a supported coding agent such as Claude Code.

```bash
brew install uv
uv tool install specify-cli
specify version
```

If the terminal can't find `specify`, run `uv tool update-shell` and open a new terminal.

`specify check` lists which coding agents it can find on your machine. You only need the one you use.

## Set up a project

**New project:**

```bash
specify init my-project --integration claude
cd my-project
```

**Existing project:** commit or stash your work first, so everything Spec Kit adds shows up in a diff. Then, from the project root:

```bash
specify init --here --integration claude
```

It asks for confirmation if the folder isn't empty. `--force` skips that question and can overwrite files at the paths Spec Kit manages.

Restart Claude Code if the `/speckit-*` skills don't appear.

### What gets added

```text
.specify/
  memory/constitution.md   your project's principles
  templates/               templates for the spec, plan, tasks and checklists
  scripts/bash/            helper scripts the skills run
  workflows/               automation workflows
  feature.json             which feature is active (created later, not committed)
.claude/skills/speckit-*/  the skills
specs/                     one folder per feature (created later)
```

### Every file explained

Of the files that setup adds, `constitution.md` is the only one you normally need to fill in. Spec Kit looks after the rest.

**Settings: `.specify/`**

| File                | What it means                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------- |
| `init-options.json` | Remembers the choices made during `specify init`: Claude, shell scripts, version 1.5.1.     |
| `integration.json`  | Says which coding agents are set up in this project. Here, only Claude.                     |
| `.gitignore`        | Keeps files that only matter on your machine, such as `feature.json`, out of Git.           |
| `feature.json`      | Points to the feature you are working on now. It appears once you start your first feature. |

**Install records: `.specify/integrations/`**

A manifest is a list of installed files, each with a fingerprint (hash) of its content. Upgrades use it to spot files you have changed.

| File                    | What it means                           |
| ----------------------- | --------------------------------------- |
| `claude.manifest.json`  | Lists the nine `/speckit-*` skills.     |
| `speckit.manifest.json` | Lists the shared scripts and templates. |

**Project rules: `.specify/memory/`**

This folder holds what the agent should always remember about your project.

| File                          | What it means                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------- |
| `constitution.md`             | Your project's main rules. Plans are checked against it. Fill it in with `/speckit-constitution`. |
| `.constitution-template.json` | Records which template the constitution was made from, with its fingerprint.                      |

**Scripts: `.specify/scripts/bash/`**

A `.sh` file is a list of terminal commands saved in a file. The skills run these for routine jobs such as finding folders and copying templates, so you don't need to run them yourself.

| File                     | What it does                                                                                                                                    | Used by                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `common.sh`              | Shared helper functions, such as finding the project root and the current feature.                                                              | All the other scripts                                                   |
| `check-prerequisites.sh` | Checks that the files a step needs exist. For example, there must be a plan before you implement.                                               | `clarify`, `checklist`, `analyze`, `implement`, `converge`              |
| `create-new-feature.sh`  | Makes a numbered feature folder in `specs/` with a starter `spec.md`.                                                                           | No installed skill calls it; `/speckit-specify` makes the folder itself |
| `setup-plan.sh`          | Creates `plan.md` from the template, unless one already exists.                                                                                 | `plan`                                                                  |
| `setup-tasks.sh`         | Checks that the spec and plan exist, then hands over the tasks template.                                                                        | `tasks`                                                                 |
| `resolve-template.sh`    | Finds the right version of a template, using your customized one if there is one.                                                               | `specify`, `constitution`                                               |
| `markdown_sections.py`   | A small Python helper that replaces one section of a Markdown file and leaves the rest alone. Used when a preset customizes part of a template. | `common.sh`                                                             |

**Templates: `.specify/templates/`**

These are blank forms. The skills copy them and fill them in for each feature.

| File                       | What it becomes                                                   |
| -------------------------- | ----------------------------------------------------------------- |
| `constitution-template.md` | `constitution.md`: the project's rules                            |
| `spec-template.md`         | `spec.md`: what to build and why                                  |
| `plan-template.md`         | `plan.md`: how to build it                                        |
| `tasks-template.md`        | `tasks.md`: the to-do list                                        |
| `checklist-template.md`    | Files in `checklists/`: checks on the quality of the requirements |

**Workflows: `.specify/workflows/`**

| File                     | What it means                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------- |
| `speckit/workflow.yml`   | The steps that `specify workflow run speckit` runs, including the two approval stops. |
| `workflow-registry.json` | A list of the installed workflows and their versions.                                 |

**Skills: `.claude/skills/`**

| File                 | What it means                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `speckit-*/SKILL.md` | Instructions that tell Claude how to do one step. There are nine, one for each command in [The commands](#the-commands). |

**Your feature files: `specs/<feature>/`**

These don't exist yet. The skills create them as you work.

| File            | What it means                                                                | Made by                |
| --------------- | ---------------------------------------------------------------------------- | ---------------------- |
| `spec.md`       | What to build and why.                                                       | `specify`              |
| `plan.md`       | How to build it.                                                             | `plan`                 |
| `research.md`   | Technical choices and the reasons for them.                                  | `plan`                 |
| `data-model.md` | The data involved and how it connects.                                       | `plan`                 |
| `contracts/`    | How other code talks to the feature, such as its API. Only made when needed. | `plan`                 |
| `quickstart.md` | How to check that the finished feature works.                                | `plan`                 |
| `tasks.md`      | The ordered to-do list.                                                      | `tasks`                |
| `checklists/`   | Quality checks for the requirements.                                         | `specify`, `checklist` |

## Use it

Run these in the Claude Code chat, one at a time, and review each result before continuing.

### The flow

```mermaid
flowchart LR
    C["constitution<br/>once per project"] --> S[specify]
    S -.-> Q["clarify<br/>optional"]
    S --> P[plan]
    Q -.-> P
    P -.-> K["checklist<br/>optional"]
    P --> T[tasks]
    K -.-> T
    T -.-> A["analyze<br/>optional"]
    T --> I[implement]
    A -.-> I
    I --> V[converge]
    V -- gaps found --> I
    V -- converged --> D[Review and open a PR]
```

For a small feature, skip the optional steps. For a production feature, run them all.

### The commands

| Command                 | What it does                                                  | What to check                                             |
| ----------------------- | ------------------------------------------------------------- | --------------------------------------------------------- |
| `/speckit-constitution` | Records the project's principles                              | Every rule is one you really follow                       |
| `/speckit-specify`      | Writes `spec.md`: what to build and why                       | Scope is right and no tech choices crept in               |
| `/speckit-clarify`      | Asks up to 5 questions and adds your answers to the spec      | Nothing important is still vague                          |
| `/speckit-plan`         | Writes `plan.md` and design files: how to build it            | It reuses the existing architecture                       |
| `/speckit-checklist`    | Writes a checklist that tests the quality of the requirements | You tick the items, not the agent                         |
| `/speckit-tasks`        | Writes `tasks.md`, ordered by dependency                      | Tasks are small and include tests                         |
| `/speckit-analyze`      | Reports conflicts between spec, plan and tasks (read-only)    | Fix problems in the source file, then rerun               |
| `/speckit-implement`    | Works through `tasks.md` and writes the code                  | The diff, as in any code review                           |
| `/speckit-converge`     | Compares the code with the spec and adds tasks for any gaps   | Repeat implement and converge until it says **Converged** |

### Example

A made-up feature, from start to finish:

```text
/speckit-specify Let survey owners export responses as CSV. Keep the current
filters and permissions. Export only the rows the user can see.

/speckit-clarify Focus on large exports and which columns to include.

/speckit-plan Reuse the existing export code and API patterns. Add no new
dependencies.

/speckit-tasks
/speckit-analyze
/speckit-implement
/speckit-converge
```

### Run the steps automatically

You don't have to run every step by hand. Setup also installs a workflow that chains the main ones. Run it in the terminal, from the project root:

```bash
specify workflow run speckit -i spec="Let survey owners export responses as CSV"
```

It runs **specify → you approve the spec → plan → you approve the plan → tasks → implement**. Rejecting at either review stops the run.

```bash
specify workflow status            # list all runs and their IDs
specify workflow resume <run_id>   # continue a paused or failed run
```

The workflow leaves out some steps:

- `/speckit-constitution`: run it yourself once, before the first feature.
- `/speckit-clarify`, `/speckit-checklist` and `/speckit-analyze`: optional checks.
- `/speckit-converge`: run it at the end to catch anything that was missed.

You can also stay in the Claude Code chat and ask for several steps at once: "Run speckit specify, then plan and tasks, and stop after each for my review."

For your first feature, run the steps one by one. Mistakes in the spec carry through to the code, and you see what each step produces. Switch to the workflow once you trust the output.

### Tips

- Keep **what and why** in `specify`, and **how** in `plan`.
- For a large feature, ask `/speckit-implement` to do one phase at a time.
- If the requirements change, update the spec first, then the plan and tasks.
- Changing Git branch does **not** change the active feature. That is stored in `.specify/feature.json`.

## Other flows

These are optional extensions. Install them from the terminal, inside the project.

**Fix a bug:** assess the cause, fix it, then check that the symptom is gone.

```bash
specify extension add bug
```

```text
/speckit-bug-assess "Empty password crashes the login form." slug=login-crash
/speckit-bug-fix slug=login-crash
/speckit-bug-test slug=login-crash
```

**Decide whether an idea is worth building:** ends in `go`, `needs-clarification` or `kill`.

```bash
specify extension add assess
```

Then run `/speckit-assess-intake`, `-research`, `-define`, `-shape` and `-decide` in that order, with the same `slug=` each time.

**Create a numbered Git branch per feature:** `specify extension add git`.

## Update

```bash
specify self check                   # is there a newer version?
specify self upgrade                 # update the CLI
specify integration upgrade claude   # update this project's skills, scripts and templates
specify extension update             # update installed extensions
```

The project update leaves your specs, constitution and source code alone. Running `uv tool install specify-cli` again does not upgrade an existing install.

## This repository

State on 25 December 2026:

- **Already set up.** Spec Kit 1.5.1 is initialized here with the Claude integration. Don't run `specify init` again.
- **The constitution is still the blank template.** Fill it in before the first feature, using the rules the repo already has:

  ```text
  /speckit-constitution Base the principles on AGENTS.md and CODING_STANDARDS.md.
  Link to them instead of copying them, and don't invent new rules.
  ```

- **The skills are not shared through Git.** `.gitignore` excludes new folders in `.claude/skills/`, so committing `.specify/` alone gives a fresh clone the templates without the `/speckit-*` skills. Either add exceptions for them to `.gitignore`, or have each person install them locally.
- **The repo has its own similar skills:** `/to-spec`, `/to-tickets` and `/implement-spec`, which work with Linear. Pick one approach per feature so you don't end up with two specs.

## Links

- [Documentation](https://github.github.io/spec-kit/)
- [Quickstart](https://github.github.io/spec-kit/quickstart.html)
- [Using it in an existing project](https://github.github.io/spec-kit/how-to/existing-projects.html)
- [Upgrade guide](https://github.github.io/spec-kit/upgrade.html)
