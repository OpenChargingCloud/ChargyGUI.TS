/*
 * Copyright (c) 2018-2026 GraphDefined GmbH <achim.friedland@graphdefined.com>
 * This file is part of ChargyGUI <https://github.com/OpenChargingCloud/ChargyGUI.TS>
 *
 * Licensed under the Affero GPL license, Version 3.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.gnu.org/licenses/agpl.html
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import type { IChargingSession } from "@open-charging-cloud/chargy-core";

/**
 * Keeps DOM elements associated with charging sessions outside ChargyCore's
 * pure metrological data structures (strict software separation under WELMEC 7.2).
 */
export class SessionElementRegistry {

    private readonly elements = new WeakMap<IChargingSession, HTMLDivElement>();

    public set(session: IChargingSession, element: HTMLDivElement): void {
        this.elements.set(session, element);
    }

    public get(session: IChargingSession): HTMLDivElement | undefined {
        return this.elements.get(session);
    }

    public delete(session: IChargingSession): boolean {
        return this.elements.delete(session);
    }

}
