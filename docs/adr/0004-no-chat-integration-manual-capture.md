# No chat integration — external tasks are captured manually

External requests (e.g. "make this change to the prod database for me") enter the system only when the lead captures them manually — by typing them in or telling Claude. There is deliberately **no** integration with Teams, Slack, or any chat source, even though that is where such requests originate in practice.

Auto-ingesting from chat is the obvious "helpful" extension and will be proposed again; we are recording the rejection. Chat ingestion means parsing noise to find the rare real request, owning auth to a chat platform, and false captures — cost far above the value of saving a few seconds of manual entry. Capture stays manual; Claude's help is in drafting the resulting Linear Issue, not in watching a chat firehose.
