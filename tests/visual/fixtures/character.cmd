; Minimal, hand-authored .cmd fixture for the visual-regression suite (backlog
; item 025): the commands of the Commands section, one of them defined twice
; under one name, and a [Statedef -1] that leads to state 200 of character.cns
; and to a state (3000) no file of the pack defines.
[Defaults]
command.time = 15
command.buffer.time = 1

[Command]
name = "QCF_x"
command = ~D, DF, F, x

[Command]
name = "TripleKFPalm"
command = ~D, DF, F, D, DF, F, x
time = 20

[Command]
name = "TripleKFPalm"
command = ~D, DF, F, D, DF, F, y
time = 20

[Command]
name = "holdfwd"
command = /$F

[Statedef -1]

[State -1, Fireball]
type = ChangeState
value = 200
trigger1 = command = "QCF_x"
trigger1 = ctrl

[State -1, Palm]
type = ChangeState
value = 3000
trigger1 = command = "TripleKFPalm"
