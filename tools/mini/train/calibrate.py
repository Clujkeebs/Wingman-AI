"""Make quantization prompts using training rows only. Never read the benchmark."""
import json
import sys
from transformers import AutoTokenizer

tok = AutoTokenizer.from_pretrained(sys.argv[1])
data = json.load(open(sys.argv[2]))
for row in data["train"][:180]:
    head = data["system"].replace("{device}", row["device"]).replace("{today}", row["today"])
    messages = [{"role": "system", "content": head}, {"role": "user", "content": row["said"]}]
    print(tok.apply_chat_template(messages, tokenize=False, add_generation_prompt=True, enable_thinking=False)
          + row["text"] + data["end"])
