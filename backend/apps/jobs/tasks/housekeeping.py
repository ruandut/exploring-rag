"""Cron example. Cron triggers are registered with Hatchet when the worker starts and are
visible (and manually triggerable) under the task in the Hatchet UI."""

from foundation.jobs.hatchet import get_hatchet
from hatchet_sdk import Context
from pydantic import BaseModel

hatchet = get_hatchet()


class NoInput(BaseModel):
    """A cron run has no input. hatchet-sdk 2 dropped its EmptyModel, so this stands in."""


@hatchet.task(name="nightly-housekeeping", input_validator=NoInput, on_crons=["0 3 * * *"])
def nightly_housekeeping(input: NoInput, ctx: Context) -> dict:
    # Later: delete orphaned uploads, retry failed embeddings, check LLM endpoints.
    ctx.log("Nothing to clean up yet")
    return {"cleaned": 0}
