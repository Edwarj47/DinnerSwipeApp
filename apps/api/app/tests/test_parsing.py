from __future__ import annotations

from app.services.parsing import item_parts, parse_ingredients, parse_instructions


def test_ingredient_formats() -> None:
    assert len(parse_ingredients("1 lb chicken breast; 1 tsp salt; 2 cups rice")) == 3
    assert (
        parse_ingredients('["1 lb chicken breast", "1 tsp salt"]')[0]["normalized_name"]
        == "chicken breast"
    )
    structured = parse_ingredients('[{"quantity": 1, "unit": "lb", "name": "chicken breast"}]')
    assert structured[0]["quantity"] == 1.0


def test_product_names_and_serving_amounts() -> None:
    assert item_parts("chicken breast") == ("chicken breast", None, None)
    assert item_parts("2 chicken breasts") == ("chicken breasts", 2, None)
    assert item_parts("1 1/2 cups rice") == ("rice", 1.5, "cups")
    assert item_parts("1\u00bd cups rice") == ("rice", 1.5, "cups")
    assert item_parts("2% milk") == ("2% milk", None, None)
    assert item_parts("2 (15 oz) cans of beans") == ("beans", 2, "cans (15 oz)")
    assert item_parts("tomato sauce, 12 oz") == ("tomato sauce", 12, "oz")
    assert item_parts("2x400g cans diced tomatoes") == ("diced tomatoes", 2, "cans (400g)")
    assert item_parts("brown rice (12 oz)") == ("brown rice", 12, "oz")
    assert item_parts("500g flour") == ("flour", 500, "g")
    assert item_parts("1/0 lb rice")[1] is None


def test_instruction_formats() -> None:
    assert len(parse_instructions("Cook rice; Serve bowls")) == 2
    assert parse_instructions('["Cook", "Serve"]')[1]["step_number"] == 2
