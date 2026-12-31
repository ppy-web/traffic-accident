"""Shared parametric apertures, curved lens covers and reflectors."""
from . import body as b
from .geometry import trimmed, material, bsdf

crystal = material("Clear lens  /  UV filter","52647C",.12,.145)
bsdf(crystal).inputs["Alpha"].default_value = .222
bsdf(crystal).inputs["Coat Weight"].default_value = .42
bsdf(crystal).inputs["Coat Roughness"].default_value = .144
black = material("Lamp baffles","10121B",.12,.28)


def aperture(points):
    return [(p,b.at_height(p,h)) for p,h in points]


def fill(name,m,loop,f,step):
    lo,hi = min(p for p,h in loop), max(p for p,h in loop)
    down,up = min(h for p,h in loop), max(h for p,h in loop)
    core = [(lo+i*step,down+j*step) for i in range(1,int((hi-lo)/step)+1)
            for j in range(1,int((up-down)/step)+1)]
    return trimmed(name,m,loop,[],core,f)
