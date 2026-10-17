"""Shared Unicode scalar validation for original code-point text offsets."""


def is_scalar_text(value):
    """Accept supplementary characters; refuse lone surrogate code points."""
    if type(value) is not str:
        return False
    try:
        value.encode('utf-8')
    except UnicodeError:
        return False
    return True
