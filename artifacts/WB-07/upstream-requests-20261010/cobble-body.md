Hello Michael,

We are preparing redistribution attribution for software that includes Cobble 0.1.4. Could you supply the complete package-level BSD-2-Clause notice applicable to this release, including the actual copyright holder and year(s), both conditions, and the disclaimer?

The version we need to bind is:

- PyPI Cobble 0.1.4; official Git tag 0.1.4 and commit `a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37`.
- Official wheel SHA-256: `36c91b1655e599fd428e2b95fdd5f0da1ca2e9f1abb0bc871dec21a0e78a2b44`.
- Official source distribution SHA-256: `de38be1539992c8a06e569630717c485a5f91be2192c461ea2b220607dfa78aa`.

The official release README declares 2-Clause BSD and links to the OSI text; the reviewed wheel, source distribution and frozen Git tree do not contain a full package-level copyright/license notice. We have separately retained the MIT notice for the vendored `cobble.inflection` code and are asking here about the Cobble main package.

We also found a full BSD-2-Clause text in the conda-forge Cobble 0.1.4 recipe and package, originally added in https://github.com/conda-forge/staged-recipes/pull/28581. It begins with `Copyright 2024 [mwilliamson](https://github.com/mwilliamson)` and has SHA-256 `4e07167036490b84ae932218934f5474ec2bf51fb55006e426fd4cfbb2621ee5` (1301 bytes, no final newline). Its fixed source is:

https://raw.githubusercontent.com/conda-forge/cobble-feedstock/32745e73b81f3d790cf9217ce3fcb4b34aad05ab/recipe/LICENSE

If this is the correct notice for your Cobble 0.1.4 code, please explicitly confirm its copyright line, the exact full text, its application to the tag/commit above, and that we may include it with redistribution of that version. If it is not the correct notice, please provide the authoritative notice instead. We do not want to infer a copyright year or use another project's license by mistake.

A reply in the existing upstream issue, a version-bound official LICENSE file, or an original attachment would allow us to preserve a clear audit trail. There is already a related request at https://github.com/mwilliamson/python-cobble/issues/3; we are referring to it to avoid duplicating the topic.

Thank you.
