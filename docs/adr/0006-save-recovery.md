# 0006. Recover interrupted desktop saves

Each project gets a private staging directory below Graft's local application data, keyed by the canonical parent directory and project name. This keeps replay instructions outside imported folders. An OS file lock serializes cooperating Graft instances. UI requests for project listing, opening, backup and save run on blocking workers.

Changed files have a before image when applicable and an after image. The writer verifies the entire batch and publishes a versioned plan by synchronized temporary file replacement. Only then may the first target change. The snapshot remains last. An ordinary installation error publishes a rollback plan and replays the batch in reverse. Successful completion retires the plan before deleting staged bytes.

Reopening a project with a pending plan resumes the recorded direction. Repeated replay skips already matching files. A staged digest mismatch, unsupported plan, unsafe path or unexpected target bytes pauses recovery. The error identifies the staging location. Unpublished staging is discarded on the next access. Project listing recognizes an interrupted first save even when its file list is missing.

This covers process interruption. It does not guarantee power-loss durability, protection against uncooperative simultaneous writers, cross-device recovery after moving a project or recovery of unsaved editor keystrokes. Changed files require local staging space for both versions. Deleting local app data discards pending recovery plans.
