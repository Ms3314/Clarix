# Lazy exports: the legacy langgraph pipeline is only imported when asked for.
def __getattr__(name):
    if name in ("index_pdf", "search_similar"):
        from . import pipeline
        return getattr(pipeline, name)
    if name == "graph":
        from .graph import graph
        return graph
    if name == "PipelineState":
        from .state import PipelineState
        return PipelineState
    raise AttributeError(name)
