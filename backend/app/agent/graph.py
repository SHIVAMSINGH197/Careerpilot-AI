from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, START, StateGraph

from app.agent import nodes as n

NODE_NAMES = ["parse_profile", "ask_clarification", "search_jobs", "evaluate_and_filter",
              "generate_strategy", "hitl_approval", "execute_tracker_actions"]


def build_graph(checkpointer=None):
    g = StateGraph(n.AgentState)
    g.add_node("parse_profile", n.parse_profile)
    g.add_node("ask_clarification", n.ask_clarification)
    g.add_node("search_jobs", n.search_jobs)
    g.add_node("evaluate_and_filter", n.evaluate_and_filter)
    g.add_node("generate_strategy", n.generate_strategy)
    g.add_node("hitl_approval", n.hitl_approval)
    g.add_node("execute_tracker_actions", n.execute_tracker_actions)

    g.add_edge(START, "parse_profile")
    g.add_conditional_edges("parse_profile", n.route_after_parse,
                            {"ask_clarification": "ask_clarification", "search_jobs": "search_jobs"})
    g.add_edge("ask_clarification", "search_jobs")
    g.add_edge("search_jobs", "evaluate_and_filter")
    g.add_conditional_edges("evaluate_and_filter", n.route_after_eval,
                            {"search_jobs": "search_jobs", "generate_strategy": "generate_strategy"})
    g.add_edge("generate_strategy", "hitl_approval")
    g.add_conditional_edges("hitl_approval", n.route_after_approval,
                            {"execute_tracker_actions": "execute_tracker_actions", "__end__": END})
    g.add_edge("execute_tracker_actions", END)

    # Pause BEFORE hitl_approval: nothing is written until the human approves.
    return g.compile(checkpointer=checkpointer or MemorySaver(), interrupt_before=["hitl_approval"])
